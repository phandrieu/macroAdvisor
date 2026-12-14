"""Évaluation des règles : signaux → états des dimensions → étiquette → vues par segment.

Logique à trois valeurs : une condition vaut vrai, faux ou inconnu (signal abstenu). Un état ou une règle
n'est retenu que si son issue ne dépend d'aucune inconnue ; sinon la dimension s'abstient ou la règle est
« indéterminée », et la raison est donnée. Rien n'est estimé à la place d'une donnée manquante.

compute(rules, fetch, as_of) renvoie un dictionnaire JSON-sérialisable, stocké tel quel dans
engine.regime_run.result et lu par l'outil MCP get_regime.
"""

from __future__ import annotations

import datetime as dt

from .rules import DIMENSIONS, validate
from .signals import SignalBook

OPS = {
    ">=": lambda a, b: a >= b, ">": lambda a, b: a > b,
    "<=": lambda a, b: a <= b, "<": lambda a, b: a < b, "==": lambda a, b: a == b,
}


class Context:
    def __init__(self, rules: dict, signals: dict[str, dict]):
        self.rules = rules
        self.signals = signals
        self.dimensions: dict[tuple[str, str], dict] = {}

    def signal_value(self, signal_id: str):
        result = self.signals.get(signal_id)
        return result["value"] if result and result["status"] == "ok" else None

    def resolve(self, value):
        """Valeur de droite : nombre, paramètre, ou signal:<id> / -signal:<id>."""
        if isinstance(value, (int, float)):
            return float(value)
        negate = value.startswith("-")
        name = value.lstrip("-")
        if name.startswith("signal:"):
            resolved = self.signal_value(name.removeprefix("signal:"))
            return None if resolved is None else (-resolved if negate else resolved)
        return float(self.rules["params"][name])

    def left(self, ref: str):
        if ref.startswith("dimension:"):
            _, zone, dim = ref.split(":")
            return self.dimensions.get((zone, dim), {}).get("state")
        return self.signal_value(ref)

    def condition(self, c: dict) -> dict:
        actual, target = self.left(c["signal"]), c["value"]
        expected = target if c["op"] == "==" else self.resolve(target)
        result = None if actual is None or expected is None else OPS[c["op"]](actual, expected)
        return {"signal": c["signal"], "op": c["op"], "value": c["value"], "actual": actual,
                "threshold": expected, "result": result}


def tri_state(checks: list[dict], min_true: int) -> bool | None:
    """Vrai si min_true conditions sont vraies, faux si c'est devenu impossible, inconnu sinon."""
    true = sum(c["result"] is True for c in checks)
    unknown = sum(c["result"] is None for c in checks)
    if true >= min_true:
        return True
    if true + unknown < min_true:
        return False
    return None


def neutral_zones(rules: dict, signals: dict[str, dict]) -> None:
    """Ajoute {zone}_neutral_low/high : [min ; max] des estimations publiques, élargi à ± demi-largeur minimale."""
    halfwidth = float(rules["params"]["neutral_min_halfwidth_pp"])
    for neutral in rules.get("neutral", []):
        zone = neutral["zone"].lower()
        values = {e: signals[e]["value"] for e in neutral["estimates"] if signals[e]["status"] == "ok"}
        missing = [e for e in neutral["estimates"] if e not in values]
        for bound in ("low", "high"):
            signals[f"{zone}_neutral_{bound}"] = {
                "id": f"{zone}_neutral_{bound}", "zone": neutral["zone"], "unit": "%", "status": "abstain",
                "value": None, "reason": "aucune estimation publique du taux neutre disponible",
                "ref": "zone neutre : estimations publiques " + ", ".join(neutral["estimates"]),
                "confidence": "normal", "sources": [],
            }
        if not values:
            continue
        lo, hi = min(values.values()), max(values.values())
        centre, half = (lo + hi) / 2, max((hi - lo) / 2, halfwidth)
        for bound, value in (("low", centre - half), ("high", centre + half)):
            signals[f"{zone}_neutral_{bound}"].update(
                status="ok", value=round(value, 6), reason=None, estimates=values, missing_estimates=missing,
                confidence="low" if len(values) < 2 else "normal")


def evaluate_dimensions(ctx: Context) -> None:
    rules = ctx.rules
    for zone in rules["meta"]["zones"]:
        for dim in DIMENSIONS:
            states = [s for s in rules.get("state", []) if s["zone"] == zone and s["dimension"] == dim]
            entry = {"zone": zone, "dimension": dim, "state": None, "tag": None, "trend": None,
                     "confidence": "normal", "checks": [], "reason": None}
            if not states:
                entry["reason"] = "aucune série du catalogue pour cette dimension"
            for st in states:
                checks = [ctx.condition(c) for c in st["when"]]
                outcome = tri_state(checks, st.get("min_true", len(checks)))
                entry["checks"].append({"state": st["state"], "outcome": outcome, "conditions": checks})
                if outcome is None:
                    unknown = sorted({c["signal"] for c in checks if c["result"] is None})
                    entry["reason"] = f"état « {st['state']} » indéterminé : signal(aux) abstenu(s) {', '.join(unknown)}"
                    break
                if outcome:
                    entry["state"], entry["tag"] = st["state"], st.get("tag")
                    break
            used = {c["signal"] for chk in entry["checks"] for c in chk["conditions"]}
            if any(ctx.signals.get(s, {}).get("confidence") == "low" for s in used):
                entry["confidence"] = "low"
            ctx.dimensions[(zone, dim)] = entry
    for trend in rules.get("trend", []):
        entry = ctx.dimensions[(trend["zone"], trend["dimension"])]
        value, band = ctx.signal_value(trend["signal"]), ctx.signal_value(trend["band"])
        if value is not None and band is not None:
            entry["trend"] = "hausse" if value >= band and band > 0 else "baisse" if value <= -band and band > 0 else "stable"
            entry["trend_detail"] = {"signal": trend["signal"], "value": value, "band": band}


def label_zone(ctx: Context, zone: str) -> dict:
    q = ctx.rules["quadrant"]
    growth = ctx.dimensions[(zone, "croissance")]["state"]
    inflation = ctx.dimensions[(zone, "inflation")]["state"]
    abstained = [d for d in DIMENSIONS if ctx.dimensions[(zone, d)]["state"] is None]
    tags = [ctx.dimensions[(zone, d)]["tag"] for d in DIMENSIONS if ctx.dimensions[(zone, d)]["tag"]]
    if growth is None or inflation is None:
        quadrant = None
        missing = [d for d, s in (("croissance", growth), ("inflation", inflation)) if s is None]
        headline = "Indéterminé (" + " et ".join(missing) + (" abstenues)" if len(missing) > 1 else " abstenue)")
    else:
        level = ("haute" if inflation in q["high_inflation_states"]
                 else "basse" if inflation in q["low_inflation_states"] else "normale")
        quadrant = q[f"{growth}_{level}"]
        headline = quadrant
    parts = [headline] + tags
    if abstained:
        parts.append("abstient : " + ", ".join(abstained))
    return {"quadrant": quadrant, "tags": tags, "abstained": abstained, "label": " · ".join(parts),
            "low_confidence": [d for d in DIMENSIONS if ctx.dimensions[(zone, d)]["confidence"] == "low"]}


def evaluate_rules(ctx: Context) -> list[dict]:
    out = []
    for rule in ctx.rules.get("rule", []):
        entry = {"id": rule["id"], "chain": rule["chain"], "status": rule["status"], "group": rule["group"],
                 "effects": rule["effects"], "rationale": rule["rationale"], "fired": None, "conditions": []}
        if rule["status"] == "pending_data":
            entry["missing"] = rule.get("missing", [])
        else:
            checks = [ctx.condition(c) for c in rule["when"]]
            entry["conditions"] = checks
            entry["fired"] = tri_state(checks, rule.get("min_true", len(checks)))
            if entry["fired"] is None:
                entry["unknown"] = sorted({c["signal"] for c in checks if c["result"] is None})
        out.append(entry)
    return out


def score_segments(rules: dict, evaluated: list[dict]) -> list[dict]:
    lo, hi = rules["meta"]["scale_min"], rules["meta"]["scale_max"]
    segments = []
    for seg in rules["segments"]["active"]:
        touching = [r for r in evaluated if any(e["segment"] == seg["id"] for e in r["effects"])]
        live = [r for r in touching if r["status"] != "pending_data"]
        fired = [r for r in live if r["fired"] is True]
        undetermined = [r for r in live if r["fired"] is None]
        by_group: dict[str, tuple[int, dict]] = {}
        for r in fired:
            score = next(e["score"] for e in r["effects"] if e["segment"] == seg["id"])
            kept = by_group.get(r["group"])
            if kept is None or abs(score) > abs(kept[0]):
                by_group[r["group"]] = (score, r)
        raw = sum(score for score, _ in by_group.values())
        if live and len(undetermined) == len(live):
            status, score = "abstain", None
        else:
            status, score = ("partial" if undetermined else "ok"), max(lo, min(hi, raw))
        segments.append({
            "segment": seg["id"], "zone": seg["zone"], "label": seg["label"], "score": score, "status": status,
            "raw_sum": raw if score is not None else None,
            "applied": [{"rule": r["id"], "score": s, "chain": r["chain"], "status": r["status"],
                         "rationale": r["rationale"]} for s, r in by_group.values()],
            "overridden": [{"rule": r["id"], "group": r["group"]} for r in fired
                           if by_group[r["group"]][1] is not r],
            "undetermined": [{"rule": r["id"], "unknown": r.get("unknown", [])} for r in undetermined],
            "pending": [{"rule": r["id"], "missing": r.get("missing", [])} for r in touching
                        if r["status"] == "pending_data"],
        })
    for seg in rules["segments"]["blank"]:
        pending = [{"rule": r["id"], "missing": r.get("missing", [])} for r in evaluated
                   if r["status"] == "pending_data" and any(e["segment"] == seg["id"] for e in r["effects"])]
        segments.append({"segment": seg["id"], "zone": seg["zone"], "label": seg["label"], "score": None,
                         "status": "blank", "missing": seg["missing"], "applied": [], "overridden": [],
                         "undetermined": [], "pending": pending})
    return segments


def warnings_for(signals: dict[str, dict], evaluated: list[dict]) -> list[str]:
    warnings = []
    substitutes = sorted({s for sig in signals.values() for s in sig.get("substitutes", [])})
    for text in substitutes:
        warnings.append(f"Substitut, pas la série du catalogue : {text}")
    if any(sig.get("reconstructed") for sig in signals.values()):
        names = sorted(sig["id"] for sig in signals.values() if sig.get("reconstructed"))
        warnings.append("Valeurs reconstituées après coup (pas captées en direct) dans : " + ", ".join(names))
    for r in evaluated:
        if r["status"] == "proxy" and r["fired"]:
            warnings.append(f"Règle {r['id']} appliquée par approximation : {r['rationale']}")
    return warnings


def compute(rules: dict, fetch, as_of: dt.datetime) -> dict:
    """Calcule le régime à as_of. fetch(source) renvoie un signals.Fetched lu point-in-time."""
    errors = validate(rules)
    if errors:
        raise ValueError("Règles invalides :\n- " + "\n- ".join(errors))
    if as_of.tzinfo is None:
        raise ValueError("as_of doit porter un fuseau horaire")
    book = SignalBook(rules, fetch, as_of)
    signals = book.compute_all()
    neutral_zones(rules, signals)
    ctx = Context(rules, signals)
    evaluate_dimensions(ctx)
    evaluated = evaluate_rules(ctx)
    zones = {}
    for zone in rules["meta"]["zones"]:
        zones[zone] = label_zone(ctx, zone)
        zones[zone]["dimensions"] = {d: ctx.dimensions[(zone, d)] for d in DIMENSIONS}
    return {
        "as_of": as_of.isoformat(),
        "rules_version": rules["meta"]["version"],
        "zones": zones,
        "segments": score_segments(rules, evaluated),
        "rules": evaluated,
        "signals": signals,
        "warnings": warnings_for(signals, evaluated),
        "disclaimer": ("Régime calculé par des règles déterministes (engine/rules.toml). Les chaînes causales "
                       "sont des hypothèses d'Amundi, pas des relations validées ; aucune performance "
                       "prédictive n'est démontrée."),
    }
