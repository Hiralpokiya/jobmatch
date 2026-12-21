"""Collect jobs from every company in companies.json, filter them, and store them.

Usage:
    python -m jobmatch.collect --dry-run          # print a summary, no database
    python -m jobmatch.collect                    # upsert into DATABASE_URL
"""
from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

import httpx
from dotenv import load_dotenv

from jobmatch.filters import evaluate
from jobmatch.models import FilterResult, Job
from jobmatch.sources import ashby, greenhouse, lever

FETCHERS = {"greenhouse": greenhouse.fetch, "lever": lever.fetch, "ashby": ashby.fetch}
COMPANIES = Path(__file__).resolve().parent.parent / "companies.json"


def collect(client: httpx.Client, companies: list[dict]) -> tuple[list[tuple[Job, FilterResult]], list[str]]:
    rows, errors = [], []
    for c in companies:
        fetch = FETCHERS.get(c["ats"])
        if fetch is None:
            errors.append(f"{c['name']}: unknown ATS '{c['ats']}'")
            continue
        try:
            jobs = fetch(client, c["board"], c["name"])
        except httpx.HTTPError as exc:  # one bad board must not stop the run
            errors.append(f"{c['name']}: {exc.__class__.__name__}")
            continue
        rows.extend((job, evaluate(job)) for job in jobs)
    return rows, errors


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--companies", type=Path, default=COMPANIES)
    args = parser.parse_args(argv)

    load_dotenv()
    companies = json.loads(args.companies.read_text())
    with httpx.Client(timeout=20, headers={"User-Agent": "jobmatch/0.1"}) as client:
        rows, errors = collect(client, companies)

    kept = [(j, r) for j, r in rows if r.eligible]
    print(f"Fetched {len(rows)} jobs from {len(companies)} companies; {len(kept)} eligible.")
    for job, result in kept[:25]:
        print(f"  + {job.company:<18} {job.title[:55]:<55} {', '.join(result.reasons)}")
    for err in errors:
        print(f"  ! {err}", file=sys.stderr)

    if not args.dry_run:
        from jobmatch.db import save
        saved = save(os.environ["DATABASE_URL"], rows)
        print(f"Saved {saved} jobs.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
