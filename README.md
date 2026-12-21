# JobMatch

Finds early-career software jobs I can actually get, explains every decision, and (soon) tailors my resume **without inventing anything**.

Built because auto-apply tools sent 9,000+ untargeted applications for me with almost no results. JobMatch does the opposite: fewer, better-matched applications, with reasons you can check.

## How it works

```
Greenhouse / Lever / Ashby public APIs
              │  (collect.py, one adapter per ATS)
              ▼
   normalized Job model  ──►  explainable filters  ──►  Postgres + pgvector
                               (seniority, years,          │
                                clearance, citizenship,     ▼
                                no-sponsorship)       ranking (Week 2)
                                                           │
                                                           ▼
                                           honest resume tailoring + validator (Week 3)
                                                           │
                                                           ▼
                                                  Next.js dashboard (Week 4)
```

## Status

- [x] Week 1: Node + Express + TypeScript server, Greenhouse adapter, mocked-fetch tests with Vitest, Postgres schema, CI
- [ ] Week 1 (in progress): Lever and Ashby adapters, explainable eligibility filters (port from `reference/python-prototype`)
- [ ] Week 2: embeddings with pgvector, match ranking, API
- [ ] Week 3: LLM resume tailoring with a validator that rejects skills or numbers not in the source resume, plus an evaluation set
- [ ] Week 4: Next.js dashboard, deploy

## Stack

React + Vite + TypeScript (web) · Node.js + Express + TypeScript (API) · PostgreSQL + pgvector · OpenAI API · Vitest · Docker · GitHub Actions

## Run it

```bash
cd server
npm install
npm test               # Vitest, saved API responses, no network
npm run collect        # live run against companies.json
npm run dev            # API on http://localhost:4000/health

docker compose up -d   # from the repo root: Postgres 16 + pgvector
```

Add companies in `server/companies.json` (`ats` is `greenhouse`, `lever` or `ashby`; `board` is the company's board name in its careers URL).

`reference/python-prototype` is the first prototype in Python, kept for comparison.
