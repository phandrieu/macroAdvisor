"""Transforme les points lus chez le fournisseur en lignes à stocker (vintage + observation).

Logique pure, sans base de données, testée par test/test_db_ingest.py.

Règles (voir docs/database/ingestion.md) :
- alfred : chaque point porte sa date de publication ALFRED (realtime_start). Le vintage est daté de ce jour,
  à l'heure de publication du catalogue. On ne stocke que les valeurs nouvelles ou modifiées de chaque vintage :
  obs.observations_as_of retrouve l'état complet à n'importe quelle date.
- per_period : la valeur d'une période devient publique à la fin de la période + délai (calendrier). Si la
  valeur stockée change chez le fournisseur, un vintage de correction est daté de l'heure de récupération.
- available_at n'est jamais postérieur à l'heure de récupération (on l'a vue, elle était donc publique).
"""

from __future__ import annotations

import datetime as dt
from collections import Counter
from dataclasses import dataclass
from decimal import Decimal
from zoneinfo import ZoneInfo

UTC = dt.timezone.utc
RECONSTRUCTED_AFTER = dt.timedelta(days=3)
BULK_LOAD_MIN_PERIODS = 4


@dataclass(frozen=True)
class Timing:
    """Quand la valeur d'une période devient publique : fin de période + lag_days, à time, dans tz."""

    lag_days: int
    time: dt.time
    tz: str

    def available_at(self, period_end: dt.date) -> dt.datetime:
        day = period_end + dt.timedelta(days=self.lag_days)
        return dt.datetime.combine(day, self.time, ZoneInfo(self.tz)).astimezone(UTC)


@dataclass(frozen=True)
class Row:
    """Une observation à écrire et la clé de son vintage (available_at, stage, publication_type)."""

    period_start: dt.date
    period_end: dt.date
    value: Decimal | None
    missing_reason: str | None
    available_at: dt.datetime
    stage: str
    publication_type: str
    is_reconstructed: bool
    note: str | None = None


def timing_for(route, catalog):
    """Calendrier de la route, sinon celui du catalogue (release_time, release_timezone, publication_lag_days)."""
    override = route.get("timing")
    if override:
        hour, minute = (int(part) for part in override["time"].split(":"))
        return Timing(override["lag_days"], dt.time(hour, minute), override["tz"])
    release_time = catalog.get("release_time") or dt.time(23, 59)
    return Timing(catalog.get("publication_lag_days") or 0, release_time, catalog.get("release_timezone") or "UTC")


def alfred_rows(points, route, catalog, retrieved_at):
    """Un vintage par date ALFRED. Le premier vintage qui publie d'un coup de nombreuses périodes est un chargement
    en bloc d'ALFRED (série ajoutée après coup) : marqué reconstitué."""
    timing = timing_for(route, catalog)
    release_time = catalog.get("release_time") or dt.time(23, 59)
    tz = ZoneInfo(catalog.get("release_timezone") or timing.tz)
    first_seen = {}
    for point in sorted(points, key=lambda p: p.realtime_start):
        first_seen.setdefault(point.period_start, point.realtime_start)
    new_periods_by_date = Counter(first_seen.values())
    earliest = min(new_periods_by_date) if new_periods_by_date else None
    rows = []
    for point in points:
        published = dt.datetime.combine(point.realtime_start, release_time, tz).astimezone(UTC)
        introduces = new_periods_by_date.get(point.realtime_start, 0) > 0
        bulk = point.realtime_start == earliest and new_periods_by_date[earliest] >= BULK_LOAD_MIN_PERIODS
        rows.append(Row(
            point.period_start, point.period_end, point.value, point.missing_reason,
            min(published, retrieved_at),
            route["first_stage"] if introduces else route.get("revision_stage", "unspecified"),
            "standard", bulk,
            "Chargement en bloc d'ALFRED : dates de publication antérieures inconnues" if bulk else None,
        ))
    return rows


def per_period_rows(points, route, catalog, retrieved_at, latest):
    """latest : {period_start: Decimal | None} déjà stocké (état le plus récent)."""
    timing = timing_for(route, catalog)
    rows = []
    for point in points:
        if point.period_start in latest:
            old = latest[point.period_start]
            if old == point.value:
                continue
            rows.append(Row(point.period_start, point.period_end, point.value, point.missing_reason, retrieved_at,
                            route["first_stage"], "correction", False,
                            f"Valeur modifiée chez le fournisseur (ancienne valeur : {old})"))
            continue
        published = timing.available_at(point.period_end)
        available_at = min(published, retrieved_at)
        rows.append(Row(point.period_start, point.period_end, point.value, point.missing_reason, available_at,
                        route["first_stage"], "standard", retrieved_at - published > RECONSTRUCTED_AFTER,
                        None))
    return rows


def incremental_start(route, last_period, overlap_days=45):
    """Première période à redemander : la dernière stockée moins une marge, pour voir les corrections récentes."""
    if last_period is None:
        return None
    start = last_period - dt.timedelta(days=overlap_days)
    return max(start, dt.date.fromisoformat(route["history_start"]))
