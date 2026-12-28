"""Back-test du moteur : le régime recalculé point-in-time à chaque fin de mois, puis ce qu'auraient donné ses vues.

À chaque date de la grille (fin de mois, 23:59:59 UTC), le moteur tourne avec la seule information connue ce
jour-là (make_fetch lit obs.observations_as_of et engine.input_as_of à cette date) : aucune donnée postérieure
n'entre dans la vue. L'issue, elle, est mesurée après coup : variation du proxy de marché de chaque segment
jusqu'au point suivant, avec les valeurs connues aujourd'hui.

Points de base captés (pnl_bp) = position × sens × variation (pb), avec position = score / 4 (de −1 à +1 :
une vue de +4 capte toute la variation). Sens : −1 pour la duration et le spread périphérique (gain quand le
taux ou l'écart baisse), +1 pour la courbe (gain quand la pente monte). Ni portage, ni roulement, ni coûts.

Les segments sans proxy de marché (crédit, indexées, change : segments « blank » du moteur) ne sont pas évalués.
Le résultat est stocké dans engine.backtest_run / backtest_point / backtest_outcome (migration 0012) et servi par
agent.get_backtest (fenêtre, région) et agent.get_backtest_point (un mois en détail). Documentation : docs/engine.md.
"""

from __future__ import annotations

import calendar
import datetime as dt
import json

from .evaluate import compute
from .signals import Fetched, Obs

UTC = dt.timezone.utc

# Proxy de marché de chaque segment évalué. legs : (code du catalogue, coefficient) ; unit : unité du niveau.
# Les pentes reprennent la construction du moteur (us_curve_proxy_bp : 10 ans − taux directeur, faute de 2 ans).
MARKETS: dict[str, dict] = {
    "us_duration": {"label": "UST 10y yield", "legs": [("D-1015", 1)], "unit": "%", "direction": -1},  # US-UST-PAR10Y
    "us_curve": {"label": "UST 10y − fed funds upper bound", "legs": [("D-1015", 1), ("D-1009", -1)], "unit": "%", "direction": 1},  # US-UST-PAR10Y ; US-FED-FFR
    "eu_duration": {"label": "Bund 10y yield (Bundesbank curve, substitute)", "legs": [("D-1012", 1)], "unit": "%", "direction": -1},  # DE-EUREX-FGBL
    "eu_curve": {"label": "Bund 10y − ECB deposit rate", "legs": [("D-1012", 1), ("D-1010", -1)], "unit": "%", "direction": 1},  # DE-EUREX-FGBL ; EZ-ECB-DFR
    "eu_periphery": {"label": "BTP–Bund 10y spread", "legs": [("D-1017", 1)], "unit": "bp", "direction": -1},  # IT-CALC-BTPBUND10Y
}
TO_BP = {"%": 100.0, "bp": 1.0}

DEFAULT_FIRST = dt.date(2016, 1, 31)   # le catalogue de marché commence en 2015 ; les fenêtres de percentile demandent un historique
KEEP = 3                               # back-tests gardés en base (les plus récents)

CAVEATS = [
    "Chaque vue est calculée avec la seule information connue à la date (point-in-time) ; l'issue est mesurée après coup, avec les valeurs connues aujourd'hui.",
    "Points de base captés = score / 4 × sens × variation du proxy sur le mois suivant : ni portage, ni roulement, ni coûts de transaction.",
    "Les pentes sont approchées par 10 ans − taux directeur (pas de 2 ans dans le catalogue) ; le Bund 10 ans vient de la courbe Bundesbank (substitut).",
    "Certaines entrées publiques (taux neutres HLW, projections du FOMC, point mort) ont un historique reconstitué après coup : signalé dans les avertissements de chaque mois.",
    "Les règles ont été écrites en 2026 : le back-test mesure leur cohérence sur le passé, pas une performance hors échantillon.",
]


# ---------- Grille et niveaux (fonctions pures) ----------

def month_ends(first: dt.date, last: dt.date) -> list[dt.datetime]:
    """Fins de mois de first à last inclus, à 23:59:59 UTC (toute la journée est connue)."""
    out = []
    year, month = first.year, first.month
    while (year, month) <= (last.year, last.month):
        day = dt.date(year, month, calendar.monthrange(year, month)[1])
        if first <= day <= last:
            out.append(dt.datetime.combine(day, dt.time(23, 59, 59), UTC))
        year, month = (year + 1, 1) if month == 12 else (year, month + 1)
    return out


def last_month_end(today: dt.date) -> dt.date:
    """Dernière fin de mois passée ou égale à today."""
    if today.day == calendar.monthrange(today.year, today.month)[1]:
        return today
    first = today.replace(day=1)
    return first - dt.timedelta(days=1)


def level_at(observations: list[Obs], day: dt.date) -> float | None:
    """Dernière valeur dont la période commence au plus tard à day (série triée par période)."""
    value = None
    for obs in observations:
        if obs.period_start > day:
            break
        value = obs.value
    return value


def market_level(segment: str, series: dict[str, list[Obs]], day: dt.date) -> float | None:
    """Niveau du proxy d'un segment à day : combinaison des jambes, None si une jambe manque."""
    total = 0.0
    for code, coef in MARKETS[segment]["legs"]:
        value = level_at(series.get(code, []), day)
        if value is None:
            return None
        total += coef * value
    return total


def outcomes(points: list[dict], series: dict[str, list[Obs]]) -> list[dict]:
    """Une ligne par (point, segment évalué) : score, niveau, niveau au point suivant, variation et pb captés.

    points : [{as_of, segments: [{segment, zone, label, score, status, applied}]}] dans l'ordre des dates.
    Le dernier point n'a pas encore d'issue (variation inconnue). applied garde les règles retenues et leur effet,
    pour attribuer les points de base captés à chaque règle (effet / 4 × sens × variation).
    """
    rows = []
    for i, point in enumerate(points):
        day = point["as_of"].date()
        next_day = points[i + 1]["as_of"].date() if i + 1 < len(points) else None
        for seg in point["segments"]:
            market = MARKETS.get(seg["segment"])
            if market is None:
                continue
            level = market_level(seg["segment"], series, day)
            next_level = market_level(seg["segment"], series, next_day) if next_day else None
            move = None if level is None or next_level is None else (next_level - level) * TO_BP[market["unit"]]
            score = seg["score"]
            pnl = None if move is None or score is None else score / 4 * market["direction"] * move
            rows.append({
                "as_of": point["as_of"], "segment": seg["segment"], "zone": seg["zone"], "label": seg["label"],
                "score": score, "status": seg["status"], "market": market["label"],
                "direction": market["direction"], "level": _round(level, 4), "next_level": _round(next_level, 4),
                "move_bp": _round(move, 2), "pnl_bp": _round(pnl, 2),
                "applied": [{"rule": a["rule"], "score": a["score"]} for a in seg.get("applied", [])],
            })
    return rows


def _round(value: float | None, digits: int) -> float | None:
    return None if value is None else round(value, digits)


def point_summary(result: dict) -> dict:
    """Résumé d'un mois pour l'affichage : quadrant et états clés par zone, règles déclenchées, avertissements."""
    zones = {}
    for name, z in result["zones"].items():
        dims = z.get("dimensions", {})
        zones[name] = {
            "quadrant": z.get("quadrant"), "tags": z.get("tags", []), "abstained": z.get("abstained", []),
            "growth": dims.get("croissance", {}).get("state"), "inflation": dims.get("inflation", {}).get("state"),
            "growth_trend": dims.get("croissance", {}).get("trend"), "inflation_trend": dims.get("inflation", {}).get("trend"),
        }
    fired = [r["id"] for r in result.get("rules", []) if r.get("fired") is True]
    warnings = result.get("warnings", [])
    return {"zones": zones, "rules_fired": fired, "warnings": len(warnings),
            "reconstructed": any("reconstitu" in w for w in warnings)}


def rule_meta(rules: dict) -> dict[str, dict]:
    """Chaîne, statut et zones visées (via les segments de ses effets) de chaque règle : la base filtre l'activité
    des règles par région avec ces zones."""
    zone_of = {s["id"]: s["zone"] for s in rules["segments"]["active"] + rules["segments"]["blank"]}
    return {r["id"]: {"chain": r["chain"], "status": r["status"],
                      "zones": sorted({zone_of.get(e["segment"], "GLOBAL") for e in r.get("effects", [])})}
            for r in rules["rule"]}


def method(rules: dict, grid: list[dt.datetime]) -> dict:
    """Méthode stockée avec le back-test (engine.backtest_run.method) et renvoyée par agent.get_backtest."""
    return {
        "grid": "fin de mois, 23:59:59 UTC", "horizon": "jusqu'au point suivant (1 mois)",
        "position": "score / 4", "pnl": "position × sens × variation (pb)",
        "markets": [{"segment": seg, "label": m["label"], "legs": [list(leg) for leg in m["legs"]],
                     "unit": m["unit"], "direction": m["direction"]} for seg, m in MARKETS.items()],
        "rules": rule_meta(rules), "points": len(grid), "caveats": CAVEATS,
    }


def run_backtest(rules: dict, fetch_at, market_series: dict[str, list[Obs]], grid: list[dt.datetime], progress=None) -> dict:
    """Calcule le régime à chaque date de la grille (fetch_at(as_of) → fetch point-in-time), puis les issues."""
    points = []
    for i, as_of in enumerate(grid):
        result = compute(rules, fetch_at(as_of), as_of)
        points.append({"as_of": as_of, "result": result, "summary": point_summary(result),
                       "segments": [{k: s[k] for k in ("segment", "zone", "label", "score", "status", "applied")} for s in result["segments"]]})
        if progress:
            progress(i + 1, len(grid), as_of, result)
    return {"rules_version": rules["meta"]["version"], "grid": grid, "points": points,
            "outcomes": outcomes(points, market_series), "method": method(rules, grid)}


def segment_totals(rows: list[dict]) -> list[dict]:
    """Résumé par segment pour la ligne de commande (la base recalcule le même résumé sur la fenêtre demandée)."""
    out = []
    for seg in MARKETS:
        seg_rows = [r for r in rows if r["segment"] == seg]
        active = [r for r in seg_rows if r["score"] not in (None, 0) and r["pnl_bp"] is not None]
        out.append({
            "segment": seg, "months": len(seg_rows), "active": len(active),
            "hit_rate": (sum(1 for r in active if r["pnl_bp"] > 0) / len(active)) if active else None,
            "pnl_bp": round(sum(r["pnl_bp"] or 0 for r in seg_rows), 1),
        })
    return out


# ---------- Base ----------

def load_market_series(conn, now: dt.datetime) -> dict[str, list[Obs]]:
    """Séries des proxys de marché, telles que connues aujourd'hui (pour mesurer l'issue, pas pour décider)."""
    from .store import make_fetch

    fetch = make_fetch(conn, now)
    codes = sorted({code for m in MARKETS.values() for code, _ in m["legs"]})
    series = {}
    for code in codes:
        fetched: Fetched = fetch(code)
        series[code] = sorted(fetched.observations, key=lambda o: o.period_start)
    return series


def save_backtest(conn, backtest: dict, code_version: str | None = None, keep: int = KEEP) -> int:
    """Enregistre un back-test complet, puis ne garde que les `keep` plus récents."""
    grid = backtest["grid"]
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "INSERT INTO engine.backtest_run (rules_version, code_version, step, first_as_of, last_as_of, method) "
            "VALUES (%s, %s, 'month', %s, %s, %s::jsonb) RETURNING backtest_id",
            (backtest["rules_version"], code_version, grid[0].date(), grid[-1].date(), json.dumps(backtest["method"], ensure_ascii=False)),
        )
        backtest_id = cur.fetchone()[0]
        for p in backtest["points"]:
            zones = p["result"]["zones"]
            cur.execute(
                "INSERT INTO engine.backtest_point (backtest_id, as_of, label_us, label_ez, summary, result) "
                "VALUES (%s, %s, %s, %s, %s::jsonb, %s::jsonb)",
                (backtest_id, p["as_of"].date(), zones.get("US", {}).get("label"), zones.get("EZ", {}).get("label"),
                 json.dumps(p["summary"], ensure_ascii=False), json.dumps(p["result"], ensure_ascii=False, default=str)),
            )
        for r in backtest["outcomes"]:
            cur.execute(
                "INSERT INTO engine.backtest_outcome (backtest_id, as_of, segment, zone, label, score, status, market, "
                "direction, level, next_level, move_bp, pnl_bp, applied) "
                "VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb)",
                (backtest_id, r["as_of"].date(), r["segment"], r["zone"], r["label"], r["score"], r["status"], r["market"],
                 r["direction"], r["level"], r["next_level"], r["move_bp"], r["pnl_bp"], json.dumps(r["applied"])),
            )
        cur.execute(
            "DELETE FROM engine.backtest_run WHERE backtest_id NOT IN "
            "(SELECT backtest_id FROM engine.backtest_run ORDER BY computed_at DESC, backtest_id DESC LIMIT %s)", (keep,))
    return backtest_id


def latest_backtest(conn) -> tuple | None:
    """(computed_at, rules_version, last_as_of) du dernier back-test, ou None."""
    with conn.cursor() as cur:
        cur.execute("SELECT computed_at, rules_version, last_as_of FROM engine.backtest_run ORDER BY computed_at DESC, backtest_id DESC LIMIT 1")
        return cur.fetchone()


def backtest_due(latest: tuple | None, rules_version: str, today: dt.date, now: dt.datetime) -> bool:
    """Le service relance le back-test s'il n'existe pas, si les règles ont changé, si un mois s'est terminé
    depuis le dernier point, ou s'il date de plus de 24 h (révisions des séries)."""
    if latest is None:
        return True
    computed_at, version, last_as_of = latest
    return (version != rules_version or last_as_of < last_month_end(today)
            or now - computed_at > dt.timedelta(hours=24))
