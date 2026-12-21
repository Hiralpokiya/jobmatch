"""Postgres persistence (psycopg 3). Upsert keeps first_seen_at and refreshes last_seen_at."""
from __future__ import annotations

import psycopg

from jobmatch.models import FilterResult, Job

UPSERT = """
INSERT INTO jobs (source, external_id, company, title, location, remote, url,
                  description, posted_at, eligible, reasons, min_years)
VALUES (%(source)s, %(external_id)s, %(company)s, %(title)s, %(location)s, %(remote)s,
        %(url)s, %(description)s, %(posted_at)s, %(eligible)s, %(reasons)s, %(min_years)s)
ON CONFLICT (source, external_id) DO UPDATE SET
    title = EXCLUDED.title,
    location = EXCLUDED.location,
    remote = EXCLUDED.remote,
    url = EXCLUDED.url,
    description = EXCLUDED.description,
    posted_at = EXCLUDED.posted_at,
    eligible = EXCLUDED.eligible,
    reasons = EXCLUDED.reasons,
    min_years = EXCLUDED.min_years,
    last_seen_at = now();
"""


def save(dsn: str, rows: list[tuple[Job, FilterResult]]) -> int:
    with psycopg.connect(dsn) as conn, conn.cursor() as cur:
        cur.executemany(
            UPSERT,
            [
                {**job.model_dump(), **result.model_dump()}
                for job, result in rows
            ],
        )
    return len(rows)
