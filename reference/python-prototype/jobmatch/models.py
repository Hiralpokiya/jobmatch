"""Shared data model: every source is normalized into a Job."""
from __future__ import annotations

from datetime import datetime

from pydantic import BaseModel, Field


class Job(BaseModel):
    source: str                      # "greenhouse" | "lever" | "ashby"
    external_id: str
    company: str
    title: str
    location: str = ""
    remote: bool = False
    url: str
    description: str = ""            # plain text, HTML stripped
    posted_at: datetime | None = None


class FilterResult(BaseModel):
    eligible: bool
    reasons: list[str] = Field(default_factory=list)
    min_years: int | None = None
