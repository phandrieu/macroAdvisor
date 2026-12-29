"""Accès PostgreSQL du moteur : lecture point-in-time des sources, écriture des calculs.

- catalogue (D-XXXX) : obs.observations_as_of(series_id, as_of), plus le libellé de substitut de la route ;
- entrée publique (input:XXX) : engine.input_as_of(code, as_of) ;
- résultats : engine.regime_run (JSON complet) et engine.regime_segment (une ligne par segment).
"""

from __future__ import annotations

import datetime as dt
import json

from .signals import Fetched, Obs


def make_fetch(conn, as_of: dt.datetime):
    """fetch(source) pour signals.SignalBook, lu dans l'état connu à as_of."""

    def fetch(source: str) -> Fetched:
        with conn.cursor() as cur:
            if source.startswith("input:"):
                code = source.removeprefix("input:")
                cur.execute("SELECT 1 FROM engine.input_series WHERE input_code = %s", (code,))
                if cur.fetchone() is None:
                    return Fetched([], {"error": f"entrée {code} jamais ingérée (python -m engine ingest)"})
                cur.execute("SELECT period_start, period_end, value, available_at, is_reconstructed "
                            "FROM engine.input_as_of(%s, %s) ORDER BY period_start", (code, as_of))
                rows = cur.fetchall()
                return Fetched([Obs(r[0], r[1], float(r[2]), r[3], r[4]) for r in rows], {"kind": "input"})
            cur.execute(
                "SELECT s.series_id, src.access_status, src.substitute_label FROM catalog.series s "
                "LEFT JOIN catalog.series_source src USING (series_id) WHERE s.code = %s", (source,))
            row = cur.fetchone()
            if row is None:
                return Fetched([], {"error": f"série {source} absente du catalogue"})
            series_id, access, substitute = row
            # Lu avant les valeurs : une erreur SQL ferait échouer aussi toutes les lectures suivantes.
            cur.execute("SELECT obs.unreadable_reason(%s, %s)", (series_id, as_of))
            refusal = cur.fetchone()[0]
            if refusal:
                return Fetched([], {"error": f"lecture refusée : {refusal}"})
            cur.execute("SELECT period_start, period_end, value, available_at FROM obs.observations_as_of(%s, %s) "
                        "WHERE value IS NOT NULL ORDER BY period_start, observed_at NULLS FIRST", (series_id, as_of))
            by_period = {}
            for r in cur.fetchall():
                by_period[r[0]] = Obs(r[0], r[1], float(r[2]), r[3])  # une valeur par période (la dernière de la journée)
            info = {"kind": "catalog"}
            if access == "substitut":
                info["substitute"] = substitute
            return Fetched(list(by_period.values()), info)

    return fetch


def save_run(conn, result: dict, code_version: str | None = None) -> int:
    with conn.transaction(), conn.cursor() as cur:
        cur.execute(
            "INSERT INTO engine.regime_run (as_of, rules_version, code_version, label_us, label_ez, result) "
            "VALUES (%s, %s, %s, %s, %s, %s::jsonb) RETURNING run_id",
            (result["as_of"], result["rules_version"], code_version,
             result["zones"].get("US", {}).get("label"), result["zones"].get("EZ", {}).get("label"),
             json.dumps(result, ensure_ascii=False, default=str)),
        )
        run_id = cur.fetchone()[0]
        for seg in result["segments"]:
            cur.execute(
                "INSERT INTO engine.regime_segment (run_id, segment, zone, score, status, applied) "
                "VALUES (%s, %s, %s, %s, %s, %s::jsonb)",
                (run_id, seg["segment"], seg["zone"], seg["score"], seg["status"],
                 json.dumps(seg["applied"], ensure_ascii=False)),
            )
    return run_id


def save_references(conn, source: str, as_of: dt.date, views: list[dict]) -> int:
    """Remplace les vues de référence (source, as_of) : [{segment, score, horizon, note}]."""
    with conn.transaction(), conn.cursor() as cur:
        cur.execute("DELETE FROM engine.reference_view WHERE source = %s AND as_of = %s", (source, as_of))
        for v in views:
            cur.execute(
                "INSERT INTO engine.reference_view (source, as_of, segment, horizon, score, note) VALUES (%s, %s, %s, %s, %s, %s)",
                (source, as_of, v["segment"], v.get("horizon", "actuelle"), v["score"], v.get("note")),
            )
    return len(views)


def comparison(conn, source: str, as_of: dt.date) -> list[tuple]:
    with conn.cursor() as cur:
        cur.execute(
            "SELECT segment, horizon, reference_score, engine_score, engine_status, difference "
            "FROM engine.v_reference_comparison WHERE source = %s AND as_of = %s ORDER BY horizon, segment",
            (source, as_of))
        return cur.fetchall()
