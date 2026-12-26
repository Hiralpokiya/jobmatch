# JobMatch

Finds early-career software jobs I can actually get, explains every decision, and (soon) tailors my resume **without inventing anything**.

Built because auto-apply tools sent 9,000+ untargeted applications for me with almost no results. JobMatch does the opposite: fewer, better-matched applications, with reasons you can check.

## How it works

```
Greenhouse / Lever / Ashby / SmartRecruiters / Workable public APIs
              │  (collect.ts, one adapter per ATS)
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
                                                  React dashboard          
```

## Status

- [x] Week 1: Node + Express + TypeScript server, Greenhouse adapter, mocked-fetch tests with Vitest, Postgres schema, CI
- [x] Lever and Ashby adapters; explainable eligibility filters (seniority, years, clearance, citizenship, sponsorship, US, role) with tests
- [ ] Week 2: embeddings with pgvector, match ranking, API
- [ ] Week 3: LLM resume tailoring with a validator that rejects skills or numbers not in the source resume, plus an evaluation set
- [x] Dashboard v1: React + Vite, live data from `GET /api/matches` (funnel, eligible jobs, reasons)
- [ ] Week 4: deploy

## Stack

React + Vite + TypeScript (web) · Node.js + Express + TypeScript (API) · PostgreSQL + pgvector · OpenAI API · Vitest · Docker · GitHub Actions

## Run it

Two terminals:

```bash
# Terminal 1: the API
cd server
npm install
npm test               # Vitest, saved API responses, no network
npm run dev            # http://localhost:4000/api/matches

# Terminal 2: the dashboard
cd web
npm install
npm run dev            # open http://localhost:5173
```

`npm run collect` (in `server/`) prints today's eligible jobs in the terminal. `docker compose up -d` starts Postgres + pgvector for week 2.

Add companies in `server/companies.json` (`ats` is `greenhouse`, `lever` or `ashby`; `board` is the company's board name in its careers URL).

`reference/python-prototype` is the first prototype in Python, kept for comparison.

