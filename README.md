# GATE QUEST

**Learn. Practice. Level Up.**

A gamified GATE Computer Science preparation platform built on real previous-year questions (2021–2026). Every score, streak, level and recommendation is computed from real graded attempts stored in PostgreSQL — there are no seeded statistics, simulated users or fabricated ranks.

## What is in the app

| Area | What it does |
|------|--------------|
| **Landing & auth** | Public landing page, register, sign in, forgot / reset password |
| **Home** | Player hub: level ring and XP progress, streak and badge chips, "Today's missions" (daily quests), weak-spot trainer, badges, recent attempts and quick links |
| **Practice** | Subject, topic, quick mixed, weak-area, revision, full-paper and custom sets. Server-side grading with official keys, explanations, option notes, XP and achievement celebrations. Advanced filters stay collapsed until needed |
| **PYQ Explorer** | Year → paper → session → question hierarchy (collapsible on small screens), full-text search, filters, sorting, pagination, question palette, prev/next, self-test, solution reveal |
| **Mock tests** | Official full-session papers or custom timed papers with a GATE-style exam console: pre-exam general instructions + declaration, full-screen exam mode, server-enforced HH:MM:SS timer, question palette with GATE legend/counts, mark-for-review, clear response, autosave with retry, auto-submit on time or proctoring limit, Casio-style on-screen scientific calculator (DEG/RAD, trig, log, powers, roots, factorial, memory), and detailed results without any rank/percentile claim |
| **Subjects** | Syllabus map with real coverage, accuracy and per-topic breakdown |
| **Study Planner** | Weekly plan settings, suggestions derived from real coverage/accuracy, weekly board, daily tasks |
| **Analytics** | Activity chart, 91-day heatmap, subject accuracy, difficulty/type split, weak/strong topics, recommendations, untouched topics, recent attempts |
| **Achievements** | Level progress, level roadmap, badge collection, daily quests with idempotent claiming |
| **Leaderboard** | Weekly / monthly / overall XP standings from the XP ledger, with the signed-in user's real rank |
| **Notes & bookmarks** | Bookmarks with collections and notes, free-form notes (optionally linked to a question), and an automatic Mistake Book with revision tracking |
| **AI Tutor** | Retrieval-grounded study assistant. Official keys and explanations are read straight from the database and labelled `verified_source`; optional LLM text is labelled `generated_ai` |
| **Profile** | Edit identity, target year/department, avatar URL, change password, view XP ledger history |
| **Admin** | Real dashboard stats, content-quality queue by flag, user search with promote/deactivate, import status, system health, and an in-memory dataset dry-run validator |

Design: a **black / grey / light-yellow / white** theme in both dark and light modes. Dark mode uses black/charcoal surfaces with a soft light-yellow (`#FFE566`) accent and white text; light mode uses white/grey surfaces, near-black text and the same light-yellow primary. Gamification is front and centre (player level ring, XP bar, streak, daily missions, badges, leaderboard) while navigation is deliberately small — five primary destinations plus a **More** menu and a **How to use** guide. Sora / Inter / JetBrains Mono typography, responsive sidebar + mobile drawer/bottom navigation, subtle motion and celebrations.

Exam console behaviour:
- Starting a mock first opens **General Instructions** with an 8-section GATE briefing and a declaration checkbox; the server-side timer starts only after you accept.
- The exam opens in full-screen (when the browser allows it) and fails open if full-screen is denied. Proctoring warns and blocks tab/window switching, losing focus, exiting full-screen, copy/cut/paste, right-click, drag and restricted shortcuts (F12, PrintScreen, Ctrl+C/X/V/A/U/S/P, devtools shortcuts). Three violations auto-submit the paper.
- Question palette statuses follow the GATE legend: Answered (yellow), Not Answered (red), Not Visited (grey), Marked for Review (white tile + dot), Answered & Marked (yellow tile + white border + dot).
- The calculator uses a dependency-free expression parser with implicit multiplication, DEG/RAD angle modes, postfix operators, memory keys and keyboard input; it is purely client-side and never alters exam answers.

## Tech stack

- **Frontend:** React 18, TypeScript (strict), Vite, Tailwind CSS, Zustand, React Router, Lucide, KaTeX, Recharts, Framer Motion
- **Backend:** Node.js, Express, TypeScript, Prisma, PostgreSQL, JWT + bcrypt, Zod, Helmet, express-rate-limit
- **Tests:** Jest + Supertest (backend unit tests) plus a live API smoke suite

## Project structure

```
GATE_APP/
├── Data/                     # Raw enriched question datasets (never modified by the app)
├── backend/
│   ├── prisma/schema.prisma  # Database schema
│   ├── scripts/import/       # Dataset importer + validators
│   ├── src/
│   │   ├── api/              # Route handlers
│   │   ├── services/         # Grading, gamification, analytics, retrieval
│   │   ├── middleware/       # Auth, admin, error handling
│   │   └── index.ts          # Entry point + route map
│   └── tests/                # Jest suites
├── frontend/
│   └── src/
│       ├── pages/            # Route pages (Practice, PYQ, MockTests, Admin, …)
│       ├── components/       # UI primitives + question renderer / MathText
│       ├── layout/           # Authenticated AppShell
│       ├── store/            # Zustand stores (auth, theme, toasts)
│       └── lib/              # Typed API client, types, formatters
├── docs/                     # Architecture, data dictionary, QA, deployment notes
└── docker-compose.yml
```

## Getting started

### Prerequisites

- Node.js 18+
- PostgreSQL 15+ (the reference setup runs Postgres 16 in WSL2; any reachable Postgres works)
- npm

### 1. Backend

```bash
cd backend
npm install
cp .env.example .env          # then edit DATABASE_URL and JWT_SECRET
npx prisma generate
npm run prisma:migrate        # or: npx prisma db push   (syncs the schema)
npm run import -- --all       # imports the datasets from ../Data
npm run dev                   # http://localhost:3001
```

> The Prisma client must be regenerated while the backend dev server is stopped on Windows (file lock).

### 2. Frontend

```bash
cd frontend
npm install
npm run dev                   # http://localhost:5173
```

Vite proxies `/api` to `http://localhost:3001`. The production bundle is built with `npm run build` (`tsc && vite build`).

### Environment variables (`backend/.env`)

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | required |
| `PORT` | API port | `3001` |
| `NODE_ENV` | `development` / `production` / `test` | `development` |
| `JWT_SECRET` | JWT signing secret — change in production | required |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `RATE_LIMIT_WINDOW_MS` / `RATE_LIMIT_MAX_REQUESTS` | API rate limit | `900000` / `600` |
| `ADMIN_EMAIL` | This email is granted admin at registration | `admin@gatequest.local` |
| `OPENAI_API_KEY` | Optional. Enables LLM-generated concept text in the AI Tutor (`gpt-4o-mini`). Without a valid key the Tutor returns verified retrieval content only | empty |

### Admin access

Register an account using the email configured in `ADMIN_EMAIL` (for example `admin@gatequest.local`); it becomes an administrator automatically. Admins can also promote or deactivate other users from **Admin → Users**; the API rejects self-demotion and self-deactivation.

## Data integrity rules

- Original question wording, options, option labels, types, marks, question numbers and official answer keys are preserved exactly as imported.
- Explanation text is only ever shown from the imported dataset — no generated explanations are substituted for missing ones.
- Answer keys flagged as conflicting, marks-to-all, alternate or needing visual review are shown with their stored verification status and never silently "fixed".
- Diagrams are stored as source text descriptions; the UI shows them as *Diagram description from source* and never draws substitutes.
- Subject labels in the source data are inconsistent and are deliberately not merged automatically.
- Time buckets (streaks, daily quests, day limits) use IST (UTC+05:30); weeks start on Monday.
- Deleting a user cascades to all user-owned rows (progress, attempts, XP ledger, bookmarks, notes, planner tasks, mock tests, achievements).

## Grading and gamification

- **MCQ:** full marks for the correct option; a wrong answer incurs a penalty of one-third of the question's marks (1/3 mark for a 1-mark MCQ, 2/3 mark for a 2-mark MCQ); unattempted scores 0.
- **MSQ:** exact set match for full marks; no negative marking.
- **NAT:** exact decimal / range comparison against the stored key; no negative marking.
- Marks-to-all questions award full marks; alternate keys are accepted.
- XP is recorded in an append-only `XpTransaction` ledger with idempotent dedupe keys. Full XP is awarded only on the first correct solve of a question; completing a mock test awards bonus XP; daily quests are auto-awarded and claimed idempotently.
- No official rank, percentile or cutoff is ever claimed. The leaderboard ranks XP actually present in the ledger.

## AI Tutor

`POST /api/ai-tutor/ask` retrieves the closest questions from the imported bank and answers from stored official keys, explanations and option notes. Each reply labels its source:

- `verified_source` — no language model is configured or used; the reply is purely source-backed.
- `generated_ai` — an LLM is configured and produced the general explanation; verified source cards are still shown separately, and any LLM failure falls back to retrieval with a notice.

## Testing

```bash
# Backend type-check, unit tests and build
cd backend
npm run type-check
npm test
npm run build

# Frontend type-check and production build
cd frontend
npm run type-check
npm run build
```

With the backend running and the dataset imported, the live API smoke suite exercises auth, catalog, practice grading, mock tests, planner, library, gamification, leaderboard, tutor and admin endpoints end to end:

```bash
cd backend
npm run smoke        # 81 checks; creates and removes its own throwaway smoke_* users
```

## Documentation

- [Project Architecture](docs/PROJECT_ARCHITECTURE.md)
- [Dataset Audit](docs/DATASET_AUDIT.md)
- [Data Dictionary](docs/DATA_DICTIONARY.md)
- [Import Guide](docs/IMPORT_GUIDE.md)
- [Quality Assurance](docs/QUALITY_ASSURANCE.md)
- [Database Setup](docs/DATABASE_SETUP.md)
- [Deployment](docs/DEPLOYMENT.md)
- [Backend README](backend/README.md)

## Data immutability

The raw files under `Data/` are treated as read-only source material. The importer and the admin dry-run validator must never rewrite original wording, options, types, marks, question numbers, answer keys or session grouping.


## Premium, trial and device security

GateQuest has a 3-day full-access trial, a ₹199 / 90-day Premium plan (Razorpay), a two-device limit with a single active
session, and an admin security console. Setup, API reference, Razorpay configuration, limitations and troubleshooting are in
[GATEQUEST_MONETIZATION_AND_SECURITY.md](GATEQUEST_MONETIZATION_AND_SECURITY.md).
