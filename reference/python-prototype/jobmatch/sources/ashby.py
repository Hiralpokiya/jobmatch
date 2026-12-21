"""Ashby public job board API.

GET https://api.ashbyhq.com/posting-api/job-board/{board}
"""
from __future__ import annotations

from datetime import datetime

import httpx

from jobmatch.models import Job
from jobmatch.text import looks_remote

BASE = "https://api.ashbyhq.com/posting-api/job-board/{board}"


def normalize(company: str, payload: dict) -> list[Job]:
    jobs = []
    for item in payload.get("jobs", []):
        location = item.get("location", "") or ""
        published = item.get("publishedAt")
        jobs.append(
            Job(
                source="ashby",
                external_id=str(item["id"]),
                company=company,
                title=item.get("title", "").strip(),
                location=location,
                remote=bool(item.get("isRemote")) or looks_remote(location),
                url=item.get("jobUrl", ""),
                description=(item.get("descriptionPlain") or "").strip(),
                posted_at=(
                    datetime.fromisoformat(published.replace("Z", "+00:00"))
                    if published
                    else None
                ),
            )
        )
    return jobs


def fetch(client: httpx.Client, board: str, company: str) -> list[Job]:
    resp = client.get(BASE.format(board=board))
    resp.raise_for_status()
    return normalize(company, resp.json())
