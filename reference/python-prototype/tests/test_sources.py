"""Source adapters are tested against saved API responses, with no network calls."""
import json
from pathlib import Path

import httpx

from jobmatch.collect import collect
from jobmatch.sources import ashby, greenhouse, lever

FIX = Path(__file__).parent / "fixtures"


def load(name):
    return json.loads((FIX / name).read_text())


def mock_client(routes: dict[str, object]) -> httpx.Client:
    """httpx client whose responses come from `routes` (URL substring -> JSON or status code)."""

    def handler(request: httpx.Request) -> httpx.Response:
        for fragment, body in routes.items():
            if fragment in str(request.url):
                if isinstance(body, int):
                    return httpx.Response(body)
                return httpx.Response(200, json=body)
        return httpx.Response(404)

    return httpx.Client(transport=httpx.MockTransport(handler))


def test_greenhouse_normalizes_and_strips_html():
    jobs = greenhouse.normalize("Acme", load("greenhouse.json"))
    assert [j.external_id for j in jobs] == ["101", "102"]
    assert jobs[0].description == "Build APIs in Python . 0-2 years of experience."
    assert jobs[0].location == "San Francisco, CA" and not jobs[0].remote
    assert jobs[1].remote  # "Remote - US"
    assert jobs[1].posted_at.tzinfo is not None


def test_lever_normalizes_epoch_ms_and_remote_flag():
    (job,) = lever.normalize("Acme", load("lever.json"))
    assert job.title == "Software Engineer (Early Career)"
    assert job.remote is True
    assert job.posted_at.year == 2025 or job.posted_at.year == 2026


def test_ashby_normalizes():
    (job,) = ashby.normalize("Acme", load("ashby.json"))
    assert job.url.endswith("/z9") and job.source == "ashby"


def test_collect_keeps_going_when_one_board_fails():
    client = mock_client({
        "boards-api.greenhouse.io": load("greenhouse.json"),
        "api.lever.co": 500,
        "api.ashbyhq.com": load("ashby.json"),
    })
    companies = [
        {"name": "Acme GH", "ats": "greenhouse", "board": "acme"},
        {"name": "Acme Lever", "ats": "lever", "board": "acme"},
        {"name": "Acme Ashby", "ats": "ashby", "board": "acme"},
    ]
    rows, errors = collect(client, companies)
    assert len(rows) == 3
    assert errors == ["Acme Lever: HTTPStatusError"]
