# JobMatch

[![CI](https://github.com/Hiralpokiya/jobmatch/actions/workflows/ci.yml/badge.svg)](https://github.com/Hiralpokiya/jobmatch/actions/workflows/ci.yml)

A job-search app for early-career engineers: it collects fresh postings straight from company job boards, ranks them against your resume with reasons you can check, fills applications for you (you review and submit), and keeps your applications up to date from your job emails.

I built it after auto-apply tools sent thousands of untargeted applications for me with almost no results. JobMatch does the opposite: fewer, better-matched applications, and it never invents anything on your resume.

**[Live demo](https://jobmatch-sigma-one.vercel.app)** (no sign-in; real postings, a fictional resume) · Full app: [jobmatch-uw55.onrender.com](https://jobmatch-uw55.onrender.com) (invite-only while Google reviews the Gmail permission)

![Jobs page](docs/screenshots/jobs.png)

## What it does

- **Collects jobs** from the public APIs of Greenhouse, Lever, Ashby, SmartRecruiters and Workable, the Adzuna search API, and the SimplifyJobs new-grad and internship lists. Companies on those lists that use Greenhouse, Lever or Ashby are added automatically. About 10,700 jobs from about 190 companies (December 2026), refreshed every 3 hours in the background.
- **Explainable filters**: level (from the title and the years asked for), country, work type, visa sponsorship and security clearance (from the description), role and date posted. Every job says why it's in or out.
- **Ranking**: 60% how closely the job reads like your resume (OpenAI embeddings), 40% how many of the tools it names are on your resume, labelled Strong, Good or Possible.
- **Honest resume tailoring**: rewrites using only facts from your resume plus keywords you confirm; anything else is rejected.
- **Applications tracker** with the resume used for each application. Jobs you applied to leave the Jobs list.
- **Inbox** (Gmail, read-only): keeps only job emails, sorts them (interview, assessment, rejection, offer...) with rules first and AI when unsure, and moves applications forward automatically, with Undo. Emails open inside the app in a sandbox.
- **Chrome extension**: Quick Apply and an apply queue. It opens each application and fills it from your profile, attaches the right resume as a PDF, and drafts answers to open questions from your resume. It never presses Submit, never touches CAPTCHAs, and leaves gender and race questions to you.
- **Daily email** with new strong and good matches, at your hour in your time zone.

| Job page | Applications | Inbox |
|---|---|---|
| ![](docs/screenshots/job-page.png) | ![](docs/screenshots/applications.png) | ![](docs/screenshots/inbox.png) |

## How it works

```
Greenhouse · Lever · Ashby · SmartRecruiters · Workable APIs     Adzuna API     SimplifyJobs lists (GitHub)
                         │                                           │                   │ (streamed)
                         └─────────────── collect (one adapter per source) ───────────────┘
                                                     │
                        normalized jobs ─► Postgres (jobs, embeddings) ─► filters ─► ranking
                                                     │                                  │
                          Express API (sessions, per-user data) ◄──────────────────────┘
                           │            │               │                   │
                      React app    Chrome extension   Gmail (read-only)   Resend (daily email)
```

**Stack**: React + Vite + TypeScript · Node.js 22 + Express + TypeScript · PostgreSQL + pgvector · OpenAI (embeddings, answers) · Vitest · Chrome extension (Manifest V3) · Render (app) + Neon (Postgres) + Vercel (demo) · GitHub Actions

## Problems worth mentioning

- **Fitting in 512 MB.** The free server crashed when the job count grew. The two job lists are 26 MB of JSON, so they're now read as a stream and only open, recent entries are kept (extra memory went from about 175 MB to about 43 MB). Job text is stored compactly (typographic quotes and dashes made V8 keep every description at 2 bytes per character), and each job's embedding key and skills are worked out once per collection instead of on every request. Measured with 11,000 jobs: peak memory 385 MB → 275 MB, first page 5.9 s → 2.5 s.
- **A bad run never wipes the jobs.** A collection that finds fewer than half the previous jobs is rejected and the last good one is kept. Collections run in the background, and descriptions already downloaded are reused.
- **Being a polite client.** One request at a time to Workday sites with retries on HTTP 429, and it stops asking for the rest of the run once a site keeps refusing.
- **Showing email safely.** Emails are cleaned with DOMParser (no scripts, forms, event handlers or `javascript:` links), shown in a sandboxed iframe with a strict Content Security Policy, and remote images (tracking pixels) are blocked until you click "Show images". Full emails are fetched only when opened and never stored.
- **Security basics.** Passwords hashed with scrypt; session tokens stored only as SHA-256 hashes in HttpOnly cookies; Gmail refresh tokens encrypted with AES-256-GCM; Gmail scope is read-only.

## Run it

Requires Node 22 and Docker.

```bash
docker compose up -d                  # Postgres + pgvector (database files in db/ run on first start)

cd server
cp ../.env.example ../.env            # then fill in your keys (OpenAI, Adzuna, Google) as needed
npm install
npm test                              # Vitest: saved API responses and fakes, no network
npm run dev                           # API on http://127.0.0.1:4000

cd ../web
npm install
npm run dev                           # app on http://localhost:5173
```

Demo mode (no server; real postings from a snapshot, fictional resume): `cd web && VITE_DEMO=true npm run dev`.

### Chrome extension

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and choose the `extension` folder.
2. Sign in to JobMatch, click the JobMatch icon to open the side panel, and switch on **Fill applications JobMatch opens**.
3. Tests: `node --test extension/test/*.test.cjs`

### Settings (environment variables)

| Name | What it does |
|---|---|
| `DATABASE_URL` | Postgres connection |
| `OPENAI_API_KEY` | Match scores, tailoring and answers (without it: filters and skills only) |
| `ADZUNA_APP_ID`, `ADZUNA_APP_KEY` | Adzuna searches (`server/searches.json`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google sign-in and Gmail |
| `RESEND_API_KEY`, `DIGEST_FROM` | Daily email |
| `ALLOWED_EMAILS` | Only these people can sign up |
| `AUTO_COLLECT_HOURS` | How often jobs are collected (default 3; 0 = off) |
| `DISCOVER_MAX_COMPANIES`, `DISCOVER_WORKDAY_MAX` | Auto-discovered companies (default 120 and 30; 0 = off) |

Companies are in `server/companies.json`, job lists in `server/lists.json`, Adzuna searches in `server/searches.json`.
