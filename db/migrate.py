"""Applique les fichiers db/migrations/NNNN_*.sql dans l'ordre, une seule fois chacun."""

import hashlib
from pathlib import Path

MIGRATIONS = Path(__file__).resolve().parent / "migrations"


def migration_files():
    return sorted(MIGRATIONS.glob("[0-9][0-9][0-9][0-9]_*.sql"))


def checksum(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def migrate(conn, log=print):
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS public.schema_migration (
          version    text PRIMARY KEY,
          checksum   text NOT NULL,
          applied_at timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    conn.commit()
    applied = dict(conn.execute("SELECT version, checksum FROM public.schema_migration").fetchall())
    count = 0
    for path in migration_files():
        version, digest = path.stem, checksum(path)
        if version in applied:
            if applied[version] != digest:
                raise RuntimeError(
                    f"La migration {path.name} a changé après son application. "
                    "Créez une nouvelle migration au lieu de modifier une migration appliquée."
                )
            continue
        with conn.transaction():
            conn.execute(path.read_text(encoding="utf-8"))
            conn.execute("INSERT INTO public.schema_migration (version, checksum) VALUES (%s, %s)", (version, digest))
        log(f"appliquée : {path.name}")
        count += 1
    log(f"{count} migration(s) appliquée(s), {len(applied) + count} au total.")
    return count
