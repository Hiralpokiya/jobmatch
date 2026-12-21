"""Explainable eligibility filters for an early-career, visa-sponsored search.

Every decision comes with human-readable reasons, so the UI can show *why*
a job was kept or rejected instead of a black-box score.
"""
from __future__ import annotations

import re

from jobmatch.models import FilterResult, Job

MAX_YEARS = 2  # Hiral-style profile: ~1.5 years of experience

SENIOR_TITLE = re.compile(
    r"\b(senior|sr\.?|staff|principal|lead|manager|director|head of|architect|"
    r"vp|chief|ii|iii|iv|level\s*[3-9])\b",
    re.I,
)
EARLY_TITLE = re.compile(
    r"\b(new grad|new college grad|early career|university grad|graduate|"
    r"junior|jr\.?|associate|entry[- ]level|engineer i|developer i)\b",
    re.I,
)
INTERN_TITLE = re.compile(r"\b(intern|internship|co-?op)\b", re.I)

CLEARANCE = re.compile(
    r"(security clearance|secret clearance|ts/sci|top secret|active clearance|"
    r"clearance required|ability to obtain (a )?clearance)",
    re.I,
)
CITIZENSHIP = re.compile(
    r"(u\.?s\.? citizen(ship)?( is)? required|must be a u\.?s\.? citizen|"
    r"u\.?s\.? citizens only|itar|u\.?s\.? person)",
    re.I,
)
NO_SPONSORSHIP = re.compile(
    r"(will not|cannot|can not|unable to|do not|does not|not able to)\s+"
    r"(provide\s+|offer\s+)?sponsor|without (visa )?sponsorship|"
    r"no (visa )?sponsorship|sponsorship is not available",
    re.I,
)
YEARS = re.compile(r"(\d{1,2})\s*\+?\s*(?:-|to|–)?\s*(?:\d{1,2}\s*)?\+?\s*years?", re.I)


def min_years_required(text: str) -> int | None:
    """Smallest 'N years' figure mentioned, ignoring obviously unrelated huge numbers."""
    values = [int(m.group(1)) for m in YEARS.finditer(text)]
    values = [v for v in values if 0 < v <= 15]
    return min(values) if values else None


def evaluate(job: Job) -> FilterResult:
    reasons: list[str] = []
    eligible = True
    title, body = job.title, job.description

    if m := SENIOR_TITLE.search(title):
        eligible = False
        reasons.append(f"senior title ('{m.group(0)}')")
    if INTERN_TITLE.search(title):
        eligible = False
        reasons.append("internship")
    if CLEARANCE.search(body):
        eligible = False
        reasons.append("requires security clearance")
    if CITIZENSHIP.search(body):
        eligible = False
        reasons.append("requires US citizenship / US person")
    if NO_SPONSORSHIP.search(body):
        eligible = False
        reasons.append("states no visa sponsorship")

    years = min_years_required(body)
    if years is not None and years > MAX_YEARS:
        eligible = False
        reasons.append(f"asks for {years}+ years")

    if eligible:
        if EARLY_TITLE.search(title):
            reasons.append("early-career title")
        if years is not None:
            reasons.append(f"asks for {years} year(s)")
        if job.remote:
            reasons.append("remote")

    return FilterResult(eligible=eligible, reasons=reasons, min_years=years)
