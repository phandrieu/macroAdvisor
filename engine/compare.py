"""Vues de référence (Amundi…) pour contrôler le moteur, jamais pour le remplacer.

Le fichier de référence reste dans data/local/ (ignoré par git) : il reprend une publication d'un tiers.
Format TOML :

    source = "Amundi, Mid-Year Outlook, juin 2026"
    as_of = 2026-06-17
    [[view]]
    segment = "us_duration"
    score = 0
    horizon = "actuelle"        # ou "S2 2026"
    note = "US Duration"

Les segments doivent exister dans engine/rules.toml.
"""

from __future__ import annotations

import datetime as dt
import tomllib

from .rules import segment_ids


def load_reference(path, rules: dict) -> tuple[str, dt.date, list[dict]]:
    with open(path, "rb") as handle:
        data = tomllib.load(handle)
    known = segment_ids(rules)
    views = data.get("view", [])
    unknown = sorted({v["segment"] for v in views} - known)
    if unknown:
        raise ValueError(f"Segments inconnus du moteur : {', '.join(unknown)}")
    for v in views:
        if not -4 <= v["score"] <= 4:
            raise ValueError(f"Score hors échelle pour {v['segment']} : {v['score']}")
    as_of = data["as_of"]
    if not isinstance(as_of, dt.date):
        as_of = dt.date.fromisoformat(str(as_of))
    return data["source"], as_of, views


def format_comparison(rows: list[tuple]) -> str:
    """Tableau texte : segment, horizon, référence, moteur, écart."""
    lines = [f"{'segment':14} {'horizon':10} {'réf.':>5} {'moteur':>7} {'écart':>6}  statut"]
    for segment, horizon, ref, engine, status, diff in rows:
        show = lambda v: "—" if v is None else f"{float(v):+.0f}"  # noqa: E731
        lines.append(f"{segment:14} {horizon:10} {show(ref):>5} {show(engine):>7} {show(diff):>6}  {status or 'pas de calcul'}")
    return "\n".join(lines)
