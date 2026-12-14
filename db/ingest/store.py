"""Écriture des lignes planifiées dans obs.* : idempotente, en trois requêtes par série.

1. COPY des lignes dans une table temporaire ;
2. INSERT des vintages manquants (clé unique : série, available_at, stade, type de publication) ;
3. INSERT des observations manquantes (clé unique : vintage, période, horodatage, contrat).
Relancer l'ingestion sur les mêmes données n'ajoute donc rien.
"""

import hashlib


def catalog_entry(cur, code):
    cur.execute(
        "SELECT series_id, release_time, release_timezone, publication_lag_days FROM catalog.series WHERE code = %s",
        (code,),
    )
    row = cur.fetchone()
    if row is None:
        return None
    return {"series_id": row[0], "release_time": row[1], "release_timezone": row[2], "publication_lag_days": row[3]}


def supplier_id(cur, name):
    cur.execute("SELECT supplier_id FROM ref.supplier WHERE name = %s", (name,))
    row = cur.fetchone()
    return row[0] if row else None


def sync_route(cur, series_id, supplier, route, url):
    """Recopie la route déclarée dans db/ingest/routes.py dans catalog.series_source."""
    cur.execute(
        """
        INSERT INTO catalog.series_source (series_id, access_status, supplier_id, adapter, source_key, source_url,
          substitute_label, value_unit_code, quote_type, vintage_method, history_start, licence, remark)
        VALUES (%(sid)s, %(status)s, %(supplier)s, %(adapter)s, %(key)s, %(url)s, %(label)s, %(unit)s, %(quote)s,
                %(method)s, %(start)s, %(licence)s, %(remark)s)
        ON CONFLICT (series_id) DO UPDATE SET access_status = EXCLUDED.access_status, supplier_id = EXCLUDED.supplier_id,
          adapter = EXCLUDED.adapter, source_key = EXCLUDED.source_key, source_url = EXCLUDED.source_url,
          substitute_label = EXCLUDED.substitute_label, value_unit_code = EXCLUDED.value_unit_code,
          quote_type = EXCLUDED.quote_type, vintage_method = EXCLUDED.vintage_method,
          history_start = EXCLUDED.history_start, licence = EXCLUDED.licence, remark = EXCLUDED.remark
        """,
        {"sid": series_id, "status": route.get("access_status", "direct"), "supplier": supplier,
         "adapter": route["adapter"], "key": route["source_key"], "url": url,
         "label": route.get("substitute_label"), "unit": route["unit"], "quote": route["quote_type"],
         "method": route["method"], "start": route["history_start"], "licence": route["licence"],
         "remark": route.get("remark")},
    )


def route_state(cur, series_id):
    cur.execute("SELECT last_success_at, last_period FROM catalog.series_source WHERE series_id = %s", (series_id,))
    row = cur.fetchone()
    return (row[0], row[1]) if row else (None, None)


def latest_values(cur, series_id):
    """État le plus récent de chaque période : {period_start: value}."""
    cur.execute("SELECT period_start, value FROM obs.observations_as_of(%s, 'infinity')", (series_id,))
    return dict(cur.fetchall())


MAX_KEPT_BYTES = 1_000_000


def record_payload(cur, supplier, series_id, url, status, content_type, body):
    """Réponse brute : contenu conservé si le fournisseur autorise le stockage et si elle pèse 1 Mo au plus,
    empreinte SHA-256 dans tous les cas."""
    digest = hashlib.sha256(body).digest()
    kept = body if len(body) <= MAX_KEPT_BYTES else None
    cur.execute(
        """
        INSERT INTO obs.raw_payload (supplier_id, series_id, source_url, http_status, content_type, sha256, storage_allowed,
                                     content, note)
        SELECT %(supplier)s, %(sid)s, %(url)s, %(status)s, %(ctype)s, %(digest)s, storage_allowed,
               CASE WHEN storage_allowed = 'oui' THEN %(body)s::bytea END,
               CASE WHEN storage_allowed = 'oui' AND %(body)s::bytea IS NOT NULL THEN NULL
                    ELSE 'Contenu non conservé (droit de stockage non établi ou réponse trop lourde) : empreinte seulement.' END
        FROM ref.supplier WHERE supplier_id = %(supplier)s
        ON CONFLICT (sha256) DO NOTHING
        RETURNING payload_id
        """,
        {"supplier": supplier, "sid": series_id, "url": url, "status": status, "ctype": content_type,
         "digest": digest, "body": kept},
    )
    row = cur.fetchone()
    if row:
        return row[0]
    cur.execute("SELECT payload_id FROM obs.raw_payload WHERE sha256 = %s", (digest,))
    return cur.fetchone()[0]


def write_rows(cur, series_id, supplier, payload_id, route, rows):
    """Retourne (vintages ajoutés, observations ajoutées)."""
    if not rows:
        return 0, 0
    cur.execute(
        """
        CREATE TEMP TABLE IF NOT EXISTS ingest_rows (
          period_start date, period_end date, value numeric, missing_reason text, available_at timestamptz,
          stage ref.release_stage, publication_type ref.publication_type, is_reconstructed boolean, note text
        ) ON COMMIT DELETE ROWS
        """
    )
    cur.execute("TRUNCATE ingest_rows")
    with cur.copy("COPY ingest_rows FROM STDIN") as copy:
        for r in rows:
            copy.write_row((r.period_start, r.period_end, r.value, r.missing_reason, r.available_at, r.stage,
                            r.publication_type, r.is_reconstructed, r.note))
    cur.execute(
        """
        INSERT INTO obs.vintage (series_id, available_at, release_stage, publication_type, supplier_id, payload_id,
                                 is_reconstructed, note)
        SELECT DISTINCT ON (available_at, stage, publication_type)
               %s, available_at, stage, publication_type, %s, %s, is_reconstructed, note
        FROM ingest_rows
        ORDER BY available_at, stage, publication_type, is_reconstructed DESC
        ON CONFLICT DO NOTHING
        """,
        (series_id, supplier, payload_id),
    )
    vintages = cur.rowcount
    cur.execute(
        """
        INSERT INTO obs.observation (vintage_id, series_id, period_start, period_end, value, unit_code, quote_type, missing_reason)
        SELECT v.vintage_id, %s, r.period_start, r.period_end, r.value, %s, %s, r.missing_reason
        FROM ingest_rows r
        JOIN obs.vintage v ON v.series_id = %s AND v.available_at = r.available_at
                          AND v.release_stage = r.stage AND v.publication_type = r.publication_type
        ON CONFLICT DO NOTHING
        """,
        (series_id, route["unit"], route["quote_type"], series_id),
    )
    return vintages, cur.rowcount


def finish(cur, series_id, status, vintages, observations, payload_id, message):
    cur.execute(
        """
        INSERT INTO obs.ingest_run (series_id, finished_at, status, vintages_added, observations_added, payload_id, message)
        VALUES (%s, now(), %s, %s, %s, %s, %s)
        """,
        (series_id, status, vintages, observations, payload_id, message),
    )
    if status == "ok":
        cur.execute(
            """
            UPDATE catalog.series_source SET last_run_at = now(), last_success_at = now(), last_error = NULL,
              last_period = (SELECT max(period_start) FROM obs.observation WHERE series_id = %s)
            WHERE series_id = %s
            """,
            (series_id, series_id),
        )
    else:
        cur.execute("UPDATE catalog.series_source SET last_run_at = now(), last_error = %s WHERE series_id = %s",
                    (message if status == "error" else None, series_id))
