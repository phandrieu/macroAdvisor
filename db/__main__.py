"""Ligne de commande de la base.

    python3 -m db migrate                applique les migrations
    python3 -m db load [--xlsx X --docx Y]  charge le classeur et la note (data/local/sources/)
    python3 -m db verify [--xlsx X]      compare la base au classeur
    python3 -m db catalogue              contrôle le catalogue actif (version, nomenclature), sans base
    python3 -m db setup                  migrate + load + verify
    python3 -m db agent-user             crée ou met à jour le login lecture seule des agents
    python3 -m db status                 migrations appliquées et volumes
    python3 -m db docs                   régénère docs/database/schema.md
    python3 -m db ingest [--series D-1001,D-1007] [--force] [--every HEURES]
                                         récupère les valeurs depuis les API (FRED, Eurostat, BCE…)
    python3 -m db yields                 récupère les taux souverains du Desk (Bonds API, 5 appels)
"""

import argparse
import os
import re
import sys

from .connection import connect, load_dotenv


def cmd_migrate(_args):
    from .migrate import migrate

    with connect(autocommit=True) as conn:
        migrate(conn)


def cmd_load(args):
    from .load import load_all

    with connect() as conn:
        load_all(conn, args.xlsx, args.docx)


def cmd_verify(args):
    from .verify import verify

    with connect() as conn:
        if verify(conn, args.xlsx):
            sys.exit(1)


def cmd_catalogue(_args):
    from .catalogue import run

    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")  # console Windows : accents et flèches
    sys.exit(1 if run() else 0)


def cmd_setup(args):
    cmd_migrate(args)
    cmd_load(args)
    cmd_verify(args)


def cmd_agent_user(_args):
    """Login du rôle macro_agent_ro. Nom et mot de passe : AGENT_DB_USER, AGENT_DB_PASSWORD (.env)."""
    from psycopg import sql

    load_dotenv()
    user = os.environ.get("AGENT_DB_USER", "macro_agent")
    password = os.environ.get("AGENT_DB_PASSWORD")
    if not password:
        sys.exit("Définissez AGENT_DB_PASSWORD dans .env (voir .env.example).")
    if not re.fullmatch(r"[a-z_][a-z0-9_]{0,62}", user):
        sys.exit("AGENT_DB_USER doit être un identifiant PostgreSQL simple (minuscules, chiffres, _).")
    with connect(autocommit=True) as conn:
        exists = conn.execute("SELECT 1 FROM pg_roles WHERE rolname = %s", (user,)).fetchone()
        verb = "ALTER" if exists else "CREATE"
        conn.execute(sql.SQL(verb + " ROLE {} LOGIN PASSWORD {}").format(sql.Identifier(user), sql.Literal(password)))
        conn.execute(sql.SQL("GRANT macro_agent_ro TO {}").format(sql.Identifier(user)))
        # Les paramètres de rôle ne s'héritent pas : on les pose sur le login lui-même.
        for setting, value in (("default_transaction_read_only", "on"), ("statement_timeout", "5s"),
                               ("idle_in_transaction_session_timeout", "30s")):
            conn.execute(sql.SQL("ALTER ROLE {} SET {} = {}").format(
                sql.Identifier(user), sql.Identifier(setting), sql.Literal(value)))
        conn.execute(sql.SQL("ALTER ROLE {} SET search_path = agent, public").format(sql.Identifier(user)))
    print(f"Login lecture seule prêt : {user}")


def cmd_status(_args):
    with connect() as conn:
        for version, applied_at in conn.execute("SELECT version, applied_at FROM public.schema_migration ORDER BY version"):
            print(f"{version}  {applied_at:%Y-%m-%d %H:%M}")
        for label, query in (
            ("séries", "SELECT count(*) FROM catalog.series"),
            ("vintages", "SELECT count(*) FROM obs.vintage"),
            ("observations", "SELECT count(*) FROM obs.observation"),
            ("constats F", "SELECT count(*) FROM review.issue"),
            ("cellules revues", "SELECT count(*) FROM review.cell_review"),
        ):
            print(f"{label:16} {conn.execute(query).fetchone()[0]}")


def cmd_docs(_args):
    from .docs import generate

    with connect() as conn:
        print(f"Écrit : {generate(conn)}")


def cmd_ingest(args):
    """Ingestion des API. --every : boucle (service de production), sinon une seule passe."""
    import time

    from . import ingest

    load_dotenv()
    codes = [c.strip() for c in args.series.split(",")] if args.series else None
    while True:
        with connect(autocommit=True) as conn:
            errors = ingest.run(conn, codes=codes, force=args.force)
        if not args.every:
            sys.exit(1 if errors else 0)
        print(f"Prochaine passe dans {args.every} h.", flush=True)
        time.sleep(args.every * 3600)


def cmd_yields(_args):
    """Taux souverains du panneau « Sovereign yields » (db/ingest/yields.py)."""
    from . import ingest
    from .ingest import yields

    load_dotenv()
    if not os.environ.get("BONDS_API_KEY"):
        sys.exit("BONDS_API_KEY absente : ajoutez-la dans .env.")
    with connect(autocommit=True) as conn:
        sys.exit(1 if yields.run(conn, ingest.http_get) else 0)


def main(argv=None):
    from .load import DEFAULT_DOCX, DEFAULT_XLSX

    parser = argparse.ArgumentParser(prog="python3 -m db", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = parser.add_subparsers(dest="command", required=True)
    for name, func in (("migrate", cmd_migrate), ("load", cmd_load), ("verify", cmd_verify), ("setup", cmd_setup),
                       ("catalogue", cmd_catalogue),
                       ("agent-user", cmd_agent_user), ("status", cmd_status), ("docs", cmd_docs), ("yields", cmd_yields)):
        p = sub.add_parser(name)
        p.add_argument("--xlsx", default=DEFAULT_XLSX)
        p.add_argument("--docx", default=DEFAULT_DOCX)
        p.set_defaults(func=func)
    p = sub.add_parser("ingest", help="récupère les valeurs depuis les API publiques")
    p.add_argument("--series", help="codes séparés par des virgules (défaut : toutes les routes)")
    p.add_argument("--force", action="store_true", help="ignore min_interval_hours")
    p.add_argument("--every", type=float, help="relance toutes les N heures (service)")
    p.set_defaults(func=cmd_ingest)
    args = parser.parse_args(argv)
    args.func(args)


if __name__ == "__main__":
    main()
