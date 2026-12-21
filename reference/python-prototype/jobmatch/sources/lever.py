"""Lever public postings API.

GET https://api.lever.co/v0/postings/{site}?mode=json
"""
from __future__ import annotations

from datetime import datetime, timezone

import httpx

from jobmatch.models import Job
from jobmatch.text import looks_remote

BASE = "https://api.lever.co/v0/postings/{site}"


def normalize(company: str, payload: list) -> list[Job]:
    jobs = []
    for item in payload:
        cats = item.get("categories") or {}
        location = cats.get("location", "") or ""
        created_ms = item.get("createdAt")
        jobs.append(
            Job(
                source="lever",
                external_id=str(item["id"]),
                company=company,
                title=item.get("text", "").strip(),
                location=location,
                remote=item.get("workplaceType") == "remote" or looks_remote(location),
                url=item.get("hostedUrl", ""),
                description=(item.get("descriptionPlain") or "").strip(),
                posted_at=(
                    datetime.fromtimestamp(created_ms / 1000, tz=timezone.utc)
                    if created_ms
                    else None
                ),
            )
        )
    return jobs


def fetch(client: httpx.Client, site: str, company: str) -> list[Job]:
    resp = client.get(BASE.format(site=site), params={"mode": "json"})
    resp.raise_for_status()
    return normalize(company, resp.json())
