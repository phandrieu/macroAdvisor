"""Calcul des signaux : série lue à as_of → série transformée → valeur réduite.

Fonctions pures (bibliothèque standard). Une série est une liste triée de Point(date, valeur), datée par
le début de la période de référence. Les transformations s'appliquent à l'état de la série connu à as_of,
c'est-à-dire à un seul vintage : une variation n'ajoute donc pas de révision (note de revue, § 03).

Décalages : pour une série mensuelle (toutes les dates au 1er du mois), « n » se compte en mois de
calendrier, et un mois manquant rend la valeur indéfinie ; sinon « n » se compte en observations.
"""

from __future__ import annotations

import datetime as dt
import math
import statistics
from dataclasses import dataclass, field


@dataclass(frozen=True)
class Obs:
    """Une valeur lue à as_of : période de référence, valeur, instant de disponibilité."""

    period_start: dt.date
    period_end: dt.date
    value: float
    available_at: dt.datetime | None = None
    reconstructed: bool = False


@dataclass(frozen=True)
class Point:
    date: dt.date
    value: float


@dataclass
class Fetched:
    """Ce que renvoie la lecture d'une source : valeurs et informations sur leur origine."""

    observations: list[Obs]
    info: dict = field(default_factory=dict)


class Abstain(Exception):
    """Le signal ne peut pas être calculé : la raison est dans le message."""


# ---------- Transformations ----------------------------------------------------------------------

def add_months(day: dt.date, months: int) -> dt.date:
    index = day.year * 12 + day.month - 1 + months
    return dt.date(index // 12, index % 12 + 1, 1)


def is_monthly(series: list[Point]) -> bool:
    if len(series) < 2 or any(p.date.day != 1 for p in series):
        return False
    gaps = [(b.date - a.date).days for a, b in zip(series, series[1:])]
    return statistics.median(gaps) >= 28


def lagged(series: list[Point], n: int):
    """Paires (point, point décalé de n) : en mois pour une série mensuelle, en observations sinon."""
    if is_monthly(series):
        by_date = {p.date: p.value for p in series}
        for p in series:
            previous = by_date.get(add_months(p.date, -n))
            if previous is not None:
                yield p, previous
    else:
        for i in range(n, len(series)):
            yield series[i], series[i - n].value


def rolling_mean(series: list[Point], window: int) -> list[Point]:
    """Moyenne des window dernières valeurs ; pour une série mensuelle, des window derniers mois consécutifs."""
    out = []
    monthly = is_monthly(series)
    by_date = {p.date: p.value for p in series}
    for i, p in enumerate(series):
        if monthly:
            values = [by_date.get(add_months(p.date, -k)) for k in range(window)]
            if any(v is None for v in values):
                continue
        else:
            if i + 1 < window:
                continue
            values = [q.value for q in series[i + 1 - window:i + 1]]
        out.append(Point(p.date, sum(values) / window))
    return out


def transform(series: list[Point], name: str, n: int | None = None) -> list[Point]:
    if name == "level":
        return list(series)
    if name == "yoy":
        return [Point(p.date, (p.value / prev - 1) * 100) for p, prev in lagged(series, 12) if prev]
    if name == "ann3m_log":
        return [Point(p.date, 400 * math.log(p.value / prev)) for p, prev in lagged(series, 3)
                if prev > 0 and p.value > 0]
    if name == "change_n":
        return [Point(p.date, p.value - prev) for p, prev in lagged(series, n)]
    if name == "logchange_n":
        return [Point(p.date, 100 * math.log(p.value / prev)) for p, prev in lagged(series, n)
                if prev > 0 and p.value > 0]
    if name == "mean3":
        return rolling_mean(series, 3)
    if name == "diff_mean3":
        return rolling_mean(transform(series, "change_n", 1), 3)
    raise ValueError(f"transformation inconnue : {name}")


def merge_first(series_list: list[list[Point]]) -> list[Point]:
    """Fusion par date : la première série qui a une valeur pour une date l'emporte."""
    merged: dict[dt.date, float] = {}
    for series in series_list:
        for p in series:
            merged.setdefault(p.date, p.value)
    return [Point(d, v) for d, v in sorted(merged.items())]


def subtract_aligned(a: list[Point], b: list[Point], scale: float = 1.0) -> list[Point]:
    """a − b aux dates de a, b pris à sa dernière valeur connue à chaque date (jointure « as of »)."""
    out, j, last_b = [], 0, None
    for p in a:
        while j < len(b) and b[j].date <= p.date:
            last_b = b[j].value
            j += 1
        if last_b is not None:
            out.append(Point(p.date, (p.value - last_b) * scale))
    return out


# ---------- Réductions ---------------------------------------------------------------------------

def pct_rank(values: list[float]) -> float:
    """Rang percentile de la dernière valeur dans la fenêtre : part des valeurs ≤ elle, en %."""
    last = values[-1]
    return 100.0 * sum(v <= last for v in values) / len(values)


def median_abs(values: list[float]) -> float:
    return statistics.median(abs(v) for v in values)


def reduce(series: list[Point], how: str, window: int | None = None, min_obs: int | None = None) -> float:
    if not series:
        raise Abstain("aucune valeur calculable")
    if how == "last":
        return series[-1].value
    values = [p.value for p in series[-window:]]
    if len(values) < min_obs:
        raise Abstain(f"historique trop court ({len(values)} valeurs, {min_obs} au moins)")
    if how == "pct_rank":
        return pct_rank(values)
    if how == "median_abs":
        return median_abs(values)
    raise ValueError(f"réduction inconnue : {how}")


# ---------- Calcul de tous les signaux ------------------------------------------------------------

def _param(rules: dict, value):
    return rules["params"][value] if isinstance(value, str) else value


class SignalBook:
    """Calcule les signaux à la demande, avec mémoire. fetch(source) → Fetched (lecture point-in-time)."""

    def __init__(self, rules: dict, fetch, as_of: dt.datetime):
        self.rules = rules
        self.fetch = fetch
        self.as_of = as_of
        self.specs = {s["id"]: s for s in rules["signal"]}
        self._fetched: dict[str, Fetched] = {}
        self._series: dict[str, tuple[list[Point], dict]] = {}
        self.results: dict[str, dict] = {}

    def source(self, code: str) -> Fetched:
        if code not in self._fetched:
            try:
                self._fetched[code] = self.fetch(code)
            except Exception as exc:  # noqa: BLE001 — une source illisible fait s'abstenir le signal
                self._fetched[code] = Fetched([], {"error": f"{type(exc).__name__} : {exc}"})
        return self._fetched[code]

    def _source_series(self, code: str, name: str, n: int | None, provenance: dict) -> list[Point]:
        fetched = self.source(code)
        provenance.setdefault("sources", []).append(code)
        if fetched.info.get("error"):
            provenance.setdefault("errors", []).append(f"{code} : {fetched.info['error']}")
        if fetched.info.get("substitute"):
            provenance.setdefault("substitutes", []).append(f"{code} : {fetched.info['substitute']}")
        obs = sorted(fetched.observations, key=lambda o: o.period_start)
        if obs:
            last = obs[-1]
            ends = provenance.setdefault("_ends", [])
            ends.append(last.period_end)
            if last.available_at:
                provenance.setdefault("_available", []).append(last.available_at)
            if any(o.reconstructed for o in obs):
                provenance["reconstructed"] = True
        return transform([Point(o.period_start, o.value) for o in obs], name, n)

    def series(self, signal_id: str) -> tuple[list[Point], dict]:
        """Série transformée (avant réduction) et provenance."""
        if signal_id in self._series:
            return self._series[signal_id]
        spec = self.specs[signal_id]
        provenance: dict = {}
        if "source" in spec:
            out = self._source_series(spec["source"], spec["transform"], spec.get("n"), provenance)
        elif "sources" in spec:
            parts = [self._source_series(sub["source"], sub["transform"], sub.get("n"), provenance)
                     for sub in spec["sources"]]
            out = merge_first(parts)
        else:
            a, b = spec["combine"]["of"]
            for other in (a, b):
                if self.get(other)["status"] != "ok":
                    provenance["blocked_by"] = other
            sa, pa = self.series(a)
            sb, pb = self.series(b)
            for key in ("sources", "substitutes", "errors", "_available"):
                provenance[key] = pa.get(key, []) + pb.get(key, [])
            # Fraîcheur : celle de la série qui porte les dates (a) ; b est contrôlé par son propre signal.
            provenance["_ends"] = pa.get("_ends", [])
            provenance["reconstructed"] = pa.get("reconstructed", False) or pb.get("reconstructed", False)
            out = subtract_aligned(sa, sb, spec["combine"].get("scale", 1.0))
        if "then" in spec:
            out = transform(out, spec["then"]["transform"], spec["then"].get("n"))
        if "scale" in spec and "combine" not in spec:
            out = [Point(p.date, p.value * spec["scale"]) for p in out]
        self._series[signal_id] = (out, provenance)
        return out, provenance

    def get(self, signal_id: str) -> dict:
        if signal_id in self.results:
            return self.results[signal_id]
        spec = self.specs[signal_id]
        self.results[signal_id] = {"id": signal_id, "status": "abstain", "reason": "calcul en cours (cycle)"}
        result = {
            "id": signal_id, "zone": spec["zone"], "unit": spec.get("unit"), "ref": spec.get("ref"),
            "confidence": spec.get("confidence", "normal"), "value": None, "status": "ok", "reason": None,
        }
        try:
            series, provenance = self.series(signal_id)
            result["sources"] = sorted(set(provenance.get("sources", [])))
            for key in ("substitutes", "errors"):
                if provenance.get(key):
                    result[key] = sorted(set(provenance[key]))
            if provenance.get("reconstructed"):
                result["reconstructed"] = True
            if provenance.get("blocked_by"):
                raise Abstain(f"dépend de {provenance['blocked_by']}, qui s'abstient")
            if provenance.get("errors") and not series:
                raise Abstain("lecture impossible : " + "; ".join(provenance["errors"]))
            if not series:
                raise Abstain("aucune donnée connue à cette date" if not provenance.get("_ends")
                              else "historique insuffisant pour la transformation")
            # Fraîcheur : dernière période connue (la plus récente des sources fusionnées).
            ends = provenance.get("_ends", [])
            if ends:
                age = (self.as_of.date() - max(ends)).days
                result["age_days"] = age
                if age > spec["max_age_days"]:
                    raise Abstain(f"donnée périmée ({age} jours, {spec['max_age_days']} au plus)")
            result["last_period"] = series[-1].date.isoformat()
            if provenance.get("_available"):
                result["available_at"] = max(provenance["_available"]).isoformat()
            window = _param(self.rules, spec.get("window"))
            min_obs = _param(self.rules, spec.get("min_obs"))
            result["value"] = round(reduce(series, spec["reduce"], window, min_obs), 6)
        except Abstain as exc:
            result["status"], result["reason"], result["value"] = "abstain", str(exc), None
        self.results[signal_id] = result
        return result

    def compute_all(self) -> dict[str, dict]:
        for signal_id in self.specs:
            self.get(signal_id)
        return self.results
