"""Greenhouse public job board API.

GET https://boards-api.greenhouse.io/v1/boards/{board}/jobs?content=true
"""
from __future__ import annotations

from datetime import datetime

import httpx

from jobmatch.models import Job
from jobmatch.text import html_to_text, looks_remote

BASE = "https://boards-api.greenhouse.io/v1/boards/{board}/jobs"


def normalize(company: str, payload: dict) -> list[Job]:
    jobs = []
    for item in payload.get("jobs", []):
        location = (item.get("location") or {}).get("name", "") or ""
        updated = item.get("updated_at")
        jobs.append(
            Job(
                source="greenhouse",
                external_id=str(item["id"]),
                company=company,
                title=item.get("title", "").strip(),
                location=location,
                remote=looks_remote(location),
                url=item.get("absolute_url", ""),
                description=html_to_text(item.get("content")),
                posted_at=datetime.fromisoformat(updated.replace("Z", "+00:00")) if updated else None,
            )
        )
    return jobs


def fetch(client: httpx.Client, board: str, company: str) -> list[Job]:
    resp = client.get(BASE.format(board=board), params={"content": "true"})
    resp.raise_for_status()
    return normalize(company, resp.json())
