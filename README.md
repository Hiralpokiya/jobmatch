# JobMatch

Finds early-career software jobs I can actually get, explains every decision, and (soon) tailors my resume **without inventing anything**.

Built because auto-apply tools sent 9,000+ untargeted applications for me with almost no results. JobMatch does the opposite: fewer, better-matched applications, with reasons you can check.


## Live demo

**[Try it →](https://YOUR-VERCEL-URL.vercel.app)** (no install, no login)

The demo is the real React app built in demo mode (`VITE_DEMO=true`): it answers its API calls in the browser from a
snapshot of real public job postings and a **fictional** resume, so there's no server, database or AI cost behind it.
Visitors can upload their own resume (PDF or .txt): it is read in the browser with pdf.js, never uploaded, and the jobs are rescored by skills against it. Changes reset on refresh. To refresh the snapshot: start the server, click **Run collector**, then `cd server && npm run demo:snapshot`.

## How it works

```
Greenhouse / Lever / Ashby / SmartRecruiters / Workable public APIs + Adzuna search API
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


## Autofill extension

`extension/` is a Chrome extension that fills job application forms from your JobMatch profile (Profile page). It never submits and never touches CAPTCHAs. Gender and race questions are always left to you; veteran and disability status are filled only if you chose an answer on the Profile page. It attaches your resume as a PDF (the version tailored for that job, if you saved one) and answers open questions from your resume with AI, filling them in for you to review (anything it can't back up from your resume is outlined in orange or left empty).

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the `extension` folder.
2. Keep the server running, open an application form, click the **JobMatch** icon to open the side panel, then **Autofill**. Chrome asks once per site for permission to fill its forms.
3. Tests: `node --test extension/test/*.test.cjs`
