import pytest

from jobmatch.filters import evaluate, min_years_required
from jobmatch.models import Job


def job(title="Software Engineer", description="", remote=False):
    return Job(source="t", external_id="1", company="Acme", title=title,
               url="https://x", description=description, remote=remote)


@pytest.mark.parametrize("title", [
    "Senior Software Engineer", "Sr. Data Engineer", "Staff Engineer",
    "Software Engineer II", "Engineering Manager", "Software Engineer III",
])
def test_senior_titles_rejected(title):
    assert not evaluate(job(title)).eligible


@pytest.mark.parametrize("title", [
    "Software Engineer, New Grad", "Associate Software Engineer",
    "Software Engineer I", "Junior Full Stack Developer",
])
def test_early_career_titles_kept(title):
    result = evaluate(job(title))
    assert result.eligible
    assert "early-career title" in result.reasons


@pytest.mark.parametrize("text, reason", [
    ("Active TS/SCI security clearance required.", "requires security clearance"),
    ("Must be a U.S. citizen due to ITAR.", "requires US citizenship / US person"),
    ("We will not sponsor visas for this role.", "states no visa sponsorship"),
    ("This role is not eligible; no visa sponsorship.", "states no visa sponsorship"),
])
def test_blockers_in_description(text, reason):
    result = evaluate(job(description=text))
    assert not result.eligible
    assert reason in result.reasons


def test_sponsorship_offered_is_not_a_blocker():
    assert evaluate(job(description="We sponsor H-1B visas.")).eligible


@pytest.mark.parametrize("text, expected", [
    ("3+ years of experience", 3),
    ("1-3 years of professional experience", 1),
    ("0 to 2 years", 2),
    ("Founded 25 years ago; 2+ years required", 2),
    ("No experience mentioned", None),
])
def test_min_years(text, expected):
    assert min_years_required(text) == expected


def test_too_many_years_rejected():
    result = evaluate(job(description="Requires 4+ years with Python."))
    assert not result.eligible and "asks for 4+ years" in result.reasons
