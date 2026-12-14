"""Ligne de commande du moteur de régime.

    python3 -m engine check                         valide engine/rules.toml
    python3 -m engine ingest [--inputs T10YIE,…] [--force]
                                                    entrées publiques hors catalogue (taux neutres, point mort…)
    python3 -m engine run [--as-of 2026-06-17] [--dry-run] [--json]
                                                    calcule le régime à as_of (défaut : maintenant) et l'enregistre
    python3 -m engine compare --reference data/local/reference/amundi_2026-06-17.toml
                                                    calcule le régime à la date de la référence et compare
    python3 -m engine backtest [--from 2016-01] [--to 2026-11] [--dry-run] [--keep 3]
                                                    régime point-in-time à chaque fin de mois et ce qu'ont capté ses vues
    python3 -m engine cycle [--every HEURES]        ingest, run, puis back-test s'il est périmé (service de production)

Base : DATABASE_URL (voir .env.example). Documentation : docs/engine.md.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import subprocess
import sys
import time

from .compare import format_comparison, load_reference
from .evaluate import compute
from .rules import RULES_PATH, load_rules, validate


def parse_as_of(text: str | None) -> dt.datetime:
    """« 2026-06-17 » → fin de journée UTC (toute la journée est connue) ; ISO avec fuseau accepté tel quel."""
    if not text:
        return dt.datetime.now(dt.timezone.utc)
    if len(text) == 10:
        return dt.datetime.combine(dt.date.fromisoformat(text), dt.time(23, 59, 59), dt.timezone.utc)
    value = dt.datetime.fromisoformat(text)
    if value.tzinfo is None:
        raise SystemExit("--as-of : précisez le fuseau (ex. 2026-06-17T18:00:00+00:00)")
    return value


def code_version() -> str | None:
    try:
        return subprocess.run(["git", "rev-parse", "--short", "HEAD"], capture_output=True, text=True,
                              check=True, timeout=5).stdout.strip() or None
    except Exception:  # noqa: BLE001 — pas de git dans l'image de production
        return None


def summary(result: dict) -> str:
    lines = [f"Régime à {result['as_of']} (règles v{result['rules_version']})"]
    for zone, z in result["zones"].items():
        lines.append(f"  {zone} : {z['label']}")
    lines.append("  Segments :")
    for s in result["segments"]:
        score = "—" if s["score"] is None else f"{s['score']:+d}"
        why = ", ".join(a["rule"] for a in s["applied"]) or {
            "blank": "données à ajouter : " + ", ".join(s.get("missing", [])),
            "abstain": "aucune règle calculable (données manquantes)",
        }.get(s["status"], "aucune règle déclenchée")
        lines.append(f"    {s['segment']:13} {score:>3}  [{s['status']}] {why}")
    for w in result["warnings"]:
        lines.append(f"  ! {w}")
    return "\n".join(lines)


def checked_rules() -> dict:
    rules = load_rules()
    errors = validate(rules)
    if errors:
        raise SystemExit("engine/rules.toml invalide :\n- " + "\n- ".join(errors))
    return rules


def cmd_check(_args):
    rules = checked_rules()
    print(f"{RULES_PATH.name} v{rules['meta']['version']} : {len(rules['signal'])} signaux, "
          f"{len(rules['state'])} états, {len(rules['rule'])} règles — valide.")


def run_once(conn, as_of: dt.datetime, dry_run=False):
    from .store import make_fetch, save_run

    result = compute(checked_rules(), make_fetch(conn, as_of), as_of)
    run_id = None if dry_run else save_run(conn, result, code_version())
    return result, run_id


def cmd_run(args):
    from db.connection import connect

    with connect() as conn:
        result, run_id = run_once(conn, parse_as_of(args.as_of), args.dry_run)
    print(json.dumps(result, ensure_ascii=False, indent=1, default=str) if args.json else summary(result))
    if run_id:
        print(f"Enregistré : engine.regime_run #{run_id}")


def cmd_ingest(args):
    from db.connection import connect, load_dotenv

    from .inputs import ingest

    load_dotenv()
    codes = [c.strip() for c in args.inputs.split(",")] if args.inputs else None
    with connect(autocommit=True) as conn:
        sys.exit(1 if ingest(conn, codes=codes, force=args.force) else 0)


def cmd_compare(args):
    from db.connection import connect

    from .store import comparison, save_references

    rules = checked_rules()
    source, as_of_date, views = load_reference(args.reference, rules)
    as_of = parse_as_of(as_of_date.isoformat())
    with connect() as conn:
        save_references(conn, source, as_of_date, views)
        result, _ = run_once(conn, as_of)
        print(summary(result))
        print(f"\nComparaison avec « {source} » ({as_of_date}) — contrôle, pas validation :")
        print(format_comparison(comparison(conn, source, as_of_date)))


def parse_month(text: str | None, end: bool) -> dt.date | None:
    """« 2016-01 » → 1er (ou dernier) jour du mois ; « 2016-01-31 » tel quel ; None si absent."""
    if not text:
        return None
    if len(text) == 7:
        first = dt.date.fromisoformat(text + "-01")
        if not end:
            return first
        return (first.replace(day=28) + dt.timedelta(days=4)).replace(day=1) - dt.timedelta(days=1)
    return dt.date.fromisoformat(text)


def backtest_once(conn, first: dt.date | None = None, last: dt.date | None = None, dry_run=False,
                  keep: int | None = None, progress=None):
    """Back-test de first à last (défaut : janvier 2016 à la dernière fin de mois), enregistré sauf dry_run."""
    from .backtest import DEFAULT_FIRST, KEEP, last_month_end, load_market_series, month_ends, run_backtest, save_backtest
    from .store import make_fetch

    now = dt.datetime.now(dt.timezone.utc)
    grid = month_ends(first or DEFAULT_FIRST, last or last_month_end(now.date()))
    if len(grid) < 2:
        raise SystemExit("Back-test : il faut au moins deux fins de mois (la dernière n'a pas encore d'issue).")
    backtest = run_backtest(checked_rules(), lambda as_of: make_fetch(conn, as_of), load_market_series(conn, now),
                            grid, progress)
    backtest_id = None if dry_run else save_backtest(conn, backtest, code_version(), keep or KEEP)
    return backtest, backtest_id


def backtest_summary(backtest: dict) -> str:
    from .backtest import segment_totals

    grid = backtest["grid"]
    lines = [f"Back-test du {grid[0].date()} au {grid[-1].date()} ({len(grid)} fins de mois, règles v{backtest['rules_version']})",
             "  Segment        mois  actifs  réussite   pb captés"]
    for t in segment_totals(backtest["outcomes"]):
        rate = "—" if t["hit_rate"] is None else f"{t['hit_rate']:.0%}"
        lines.append(f"  {t['segment']:13} {t['months']:5} {t['active']:7} {rate:>9} {t['pnl_bp']:+11.1f}")
    for zone in ("US", "EZ"):
        counts: dict[str, int] = {}
        for p in backtest["points"]:
            quadrant = p["summary"]["zones"].get(zone, {}).get("quadrant") or "Indéterminé"
            counts[quadrant] = counts.get(quadrant, 0) + 1
        lines.append(f"  {zone} : " + ", ".join(f"{q} {n} mois" for q, n in sorted(counts.items(), key=lambda x: -x[1])))
    return "\n".join(lines)


def print_progress(i: int, n: int, as_of: dt.datetime, result: dict):
    if i == n or i % 12 == 0:
        labels = " | ".join(f"{z} {v['label']}" for z, v in result["zones"].items())
        print(f"  {i:3}/{n} {as_of.date()}  {labels}", flush=True)


def cmd_backtest(args):
    from db.connection import connect

    with connect() as conn:
        backtest, backtest_id = backtest_once(conn, parse_month(args.from_, end=False), parse_month(args.to, end=True),
                                              args.dry_run, args.keep, print_progress)
    print(backtest_summary(backtest))
    if backtest_id:
        print(f"Enregistré : engine.backtest_run #{backtest_id}")


def refresh_backtest(conn):
    """Relance le back-test s'il est périmé (voir backtest.backtest_due). Une erreur ne bloque pas le régime courant."""
    from .backtest import backtest_due, latest_backtest

    now = dt.datetime.now(dt.timezone.utc)
    try:
        if not backtest_due(latest_backtest(conn), checked_rules()["meta"]["version"], now.date(), now):
            return
        backtest, backtest_id = backtest_once(conn)
        print(backtest_summary(backtest), flush=True)
        print(f"Enregistré : engine.backtest_run #{backtest_id}", flush=True)
    except Exception as exc:  # noqa: BLE001 — le back-test est secondaire : le service continue
        print(f"Back-test en échec : {exc}", file=sys.stderr, flush=True)


def cmd_cycle(args):
    from db.connection import connect, load_dotenv

    from .inputs import ingest

    load_dotenv()
    while True:
        with connect(autocommit=True) as conn:
            ingest(conn)
            result, run_id = run_once(conn, dt.datetime.now(dt.timezone.utc))
            print(summary(result), flush=True)
            print(f"Enregistré : engine.regime_run #{run_id}", flush=True)
            refresh_backtest(conn)
        if not args.every:
            return
        print(f"Prochain calcul dans {args.every} h.", flush=True)
        time.sleep(args.every * 3600)


def main(argv=None):
    parser = argparse.ArgumentParser(prog="python3 -m engine", description=__doc__,
                                     formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("check").set_defaults(func=cmd_check)
    p = sub.add_parser("ingest")
    p.add_argument("--inputs", help="codes séparés par des virgules (défaut : toutes les entrées)")
    p.add_argument("--force", action="store_true")
    p.set_defaults(func=cmd_ingest)
    p = sub.add_parser("run")
    p.add_argument("--as-of", help="date (AAAA-MM-JJ, fin de journée UTC) ou instant ISO avec fuseau")
    p.add_argument("--dry-run", action="store_true", help="calcule sans enregistrer")
    p.add_argument("--json", action="store_true", help="affiche le résultat complet")
    p.set_defaults(func=cmd_run)
    p = sub.add_parser("compare")
    p.add_argument("--reference", required=True, help="fichier TOML de vues de référence (data/local/…)")
    p.set_defaults(func=cmd_compare)
    p = sub.add_parser("backtest")
    p.add_argument("--from", dest="from_", help="premier mois (AAAA-MM ou AAAA-MM-JJ ; défaut 2016-01)")
    p.add_argument("--to", help="dernier mois (défaut : dernière fin de mois)")
    p.add_argument("--dry-run", action="store_true", help="calcule sans enregistrer")
    p.add_argument("--keep", type=int, help="back-tests gardés en base (défaut 3)")
    p.set_defaults(func=cmd_backtest)
    p = sub.add_parser("cycle")
    p.add_argument("--every", type=float, help="relance toutes les N heures (service)")
    p.set_defaults(func=cmd_cycle)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
