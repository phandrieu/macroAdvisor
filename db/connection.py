"""Connexion PostgreSQL. L'adresse vient de DATABASE_URL (voir .env.example)."""

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_URL = "postgresql://macro:macro_dev@127.0.0.1:5433/macroadvisor"


def load_dotenv(path=ROOT / ".env"):
    """Lit .env sans dépendance : KEY=VALUE, une par ligne. L'environnement l'emporte."""
    if not path.exists():
        return
    for line in path.read_text(encoding="utf-8").splitlines():
        line = line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, value = line.split("=", 1)
        os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))


def database_url():
    load_dotenv()
    return os.environ.get("DATABASE_URL", DEFAULT_URL)


def connect(url=None, **kwargs):
    import psycopg

    return psycopg.connect(url or database_url(), **kwargs)
