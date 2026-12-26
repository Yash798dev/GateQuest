# GATE QUEST Backend

Express + Prisma + PostgreSQL API for the GATE QUEST platform.

## Tech stack

- Node.js 18+, TypeScript (strict)
- Express, Helmet, CORS, express-rate-limit
- Prisma ORM + PostgreSQL
- JWT authentication with bcrypt password hashing
- Zod request validation
- Jest + Supertest for unit tests

## Setup

```bash
npm install
cp .env.example .env       # set DATABASE_URL, JWT_SECRET, ADMIN_EMAIL, optional OPENAI_API_KEY
npx prisma generate
npm run prisma:migrate     # or: npx prisma db push
npm run import -- --all    # imports ../Data/*.json
npm run dev                # http://localhost:3001
```

> On Windows, stop the dev server before running `npx prisma generate` or `npx prisma db push` (the running process locks the generated client).

## Scripts

| Script | Purpose |
|--------|---------|
| `npm run dev` | Dev server with hot reload (`ts-node-dev`) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run the compiled server |
| `npm run type-check` | `tsc --noEmit` |
| `npm test` | Jest test suites |
| `npm run smoke` | Live HTTP smoke suite (81 checks) against the running server + database; creates and removes its own throwaway `smoke_*` accounts |
| `npm run prisma:generate` | Generate Prisma client |
| `npm run prisma:migrate` | Apply/create migrations |
| `npm run prisma:studio` | Prisma Studio |
| `npm run import -- --all` | Import all datasets from `../Data` |
| `npm run import -- --file <path>` | Import a single dataset file |
| `npm run lint` | ESLint |

## Environment variables

| Variable | Description | Default |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | required |
| `PORT` | API port | `3001` |
| `NODE_ENV` | `development` / `production` / `test` | `development` |
| `JWT_SECRET` | JWT signing secret | required |
| `JWT_EXPIRES_IN` | Token lifetime | `7d` |
| `CORS_ORIGIN` | Allowed frontend origin | `http://localhost:5173` |
| `RATE_LIMIT_WINDOW_MS` | Rate-limit window in ms | `900000` |
| `RATE_LIMIT_MAX_REQUESTS` | Max requests per window | `600` |
| `ADMIN_EMAIL` | Email granted `isAdmin` on registration | `admin@gatequest.local` |
| `OPENAI_API_KEY` | Optional. When it looks like a real `sk-…` key, the AI Tutor calls OpenAI `gpt-4o-mini` for generated concept text. Otherwise the Tutor is retrieval-only | empty |
| `LOG_LEVEL` | Log level | `info` |

## API map

Base URL: `/api` (health check at `GET /health`). All `/api` routes are rate-limited, JSON bodies are limited to **5 MB**, and authenticated routes expect `Authorization: Bearer <token>`.

### Auth
| Method | Path | Notes |
|--------|------|-------|
| POST | `/auth/register` | `{email, password, fullName, displayName?, targetExamYear?, targetDepartment?}`; password ≥ 8 chars; `ADMIN_EMAIL` match → admin |
| POST | `/auth/login` | `{email, password}` → `{token, user}` |
| POST | `/auth/forgot-password` | Creates a reset token; in development the response includes the token/reset link |
| POST | `/auth/reset-password` | `{token, newPassword}` |
| POST | `/auth/logout` | Stateless acknowledgement |
| GET | `/auth/me` | Current user with progress and level |
| PUT | `/auth/profile` | `fullName, displayName, avatarUrl, targetExamYear, targetDepartment, dateOfBirth` |
| POST | `/auth/change-password` | `{currentPassword, newPassword}` |

### Catalog & questions
| Method | Path | Notes |
|--------|------|-------|
| GET | `/catalog` | Exams → papers → sessions, subjects, topics with counts |
| GET | `/questions/filters` | Distinct filter values |
| GET | `/questions` | Search/filter/sort/paginate. Solutions are intentionally stripped |
| GET | `/questions/random` | Random question |
| GET | `/questions/:id` | Question detail (no answer key / explanation) |
| POST | `/questions/:id/answer` | Stateless self-test grading (`{answer}`); returns grading + solution for signed-in users |

### Practice
| Method | Path | Notes |
|--------|------|-------|
| POST | `/practice/start` | `{mode, filters}` where mode is `subject, topic, custom, random, weak, revision, full_paper` |
| POST | `/practice/answer` | `{questionId, answer, timeTakenSeconds, practiceMode, sessionId, skip}` → grading, solution, XP/level/streak/achievement/daily-quest updates |

### Mock tests
| Method | Path | Notes |
|--------|------|-------|
| GET | `/mock-tests` | User's mocks with summary |
| POST | `/mock-tests` | `{sessionId?, testName?, count?, durationMinutes?, filters?}` |
| GET | `/mock-tests/:id` | Runner state: questions, saved answers, server deadline, marks |
| PUT | `/mock-tests/:id/answer` | `{questionId, answer, isMarkedForReview?, timeTakenSeconds?}` (MSQ stored comma-joined) |
| POST | `/mock-tests/:id/submit` | Server-side grading; idempotent for already-submitted papers |
| GET | `/mock-tests/:id/result` | Score, counts, subject breakdown, history, per-question solutions, no rank/percentile |

### Library
| Method | Path | Notes |
|--------|------|-------|
| GET | `/bookmarks` | `{bookmarks, collections, total}` |
| POST | `/bookmarks` | `{questionId, notes?, collection?}` |
| PUT | `/bookmarks/:questionId` | `{notes?, collection?}` |
| DELETE | `/bookmarks/:questionId` | Remove bookmark |
| GET | `/notes` | `?subject=&query=&questionId=` |
| POST / PUT / DELETE | `/notes`, `/notes/:id` | `{title, content, subjectCode?, questionId?}` |
| GET | `/mistakes` | `?subject=&topic=&status=all\|needs\|revised` → `{mistakes, counts}` |
| PATCH | `/mistakes/:questionId` | `{revised}` toggles revision status |

### Study planner
| Method | Path | Notes |
|--------|------|-------|
| GET | `/planner` | `{plan, hasSavedPlan, tasks}` |
| PUT | `/planner/plan` | Weekly plan settings |
| GET | `/planner/suggestions` | Real-data-backed suggestions |
| POST / PATCH / DELETE | `/planner/tasks`, `/planner/tasks/:id` | Daily tasks |

### Dashboard, analytics & gamification
| Method | Path | Notes |
|--------|------|-------|
| GET | `/home` | Day snapshot, progress, level, quests, stats, subject overview, weak/strong topics, recent attempts, mock summary, achievements |
| GET | `/analytics/me` | Activity, heatmap, subject/topic stats, difficulty/type split, recommendations, untouched topics, recent attempts |
| GET | `/gamification/achievements` | Levels, badges, daily quests |
| GET | `/gamification/quests` | Today's quests |
| POST | `/gamification/quests/claim` | Idempotent claim of completed quests |
| GET | `/gamification/xp-history?limit=` | XP ledger entries |
| GET | `/leaderboard?period=weekly\|monthly\|overall` | Real ledger standings + current user's rank (optional auth) |
| GET | `/progress/:userId` | Progress record |

### AI Tutor
`POST /ai-tutor/ask` — optional auth. Body: `{question, questionId?, history?}`. Response: `{mode, answer, answerSource, llmConfigured, llmFallback?, sources[], disclaimer}`. `sources[]` carries the real question text, options, official/alternate keys, verification statuses, explanation, option notes and provenance. Replies are always labelled `verified_source` or `generated_ai`; an LLM failure falls back to verified retrieval with `llmFallback: true`. The tutor never invents official answer keys.

### Admin (requires an active user with `isAdmin`)
| Method | Path | Notes |
|--------|------|-------|
| GET | `/admin/dashboard` | Real platform stats, content-quality counts, verification breakdown, recent attempts/users/mocks |
| GET | `/admin/users?query=&limit=&offset=` | Paginated users with progress and counts |
| GET | `/admin/users/:userId` | User detail |
| PATCH | `/admin/users/:userId` | `{isAdmin?, isActive?}`; self-demotion / self-deactivation rejected |
| GET | `/admin/health` | DB latency, runtime, counts, service configuration |
| GET | `/admin/import-status` | Imported dataset facts: answer keys, explanations, diagrams, sessions by year |
| GET | `/admin/quality-questions` | `?flag=conflict\|mta\|alternate\|requires_review\|missing_explanation\|missing_key\|diagram_no_file\|all_flagged&query=&year=&limit=&offset=` |
| POST | `/admin/validate-dataset` | Dry-run validation of a JSON array (or `{questions}` / `{dataset}`). In-memory only, max 2000 questions, 5 MB body limit; never writes |

## Grading rules

- **MCQ:** correct = +marks; wrong = −1/3 mark for a 1-mark question or −2/3 mark for a 2-mark question (one-third of the question's marks, stored as exact fractions and returned to 2 decimals); unattempted = 0.
- **MSQ:** exact set match = +marks; no negative marking; partial sets are incorrect.
- **NAT:** numeric range / exact decimal comparison with tolerance for stored ranges (e.g. `0.35-0.39`), alternates accepted; no negative marking.
- Marks-to-all (MTA) questions award full marks; conflicting keys are returned with a note rather than silently resolved.

## Gamification

- **XP:** append-only `XpTransaction` ledger with `dedupeKey`. Full XP only on the first correct solve of a question (repeat solves earn a smaller amount), +25 XP on mock submission, daily quest rewards.
- **Levels:** 10 levels — Beginner, Explorer, Problem Solver, Strategist, Expert, Master, Grandmaster, Elite, Champion, GATE Champion.
- **Streaks & quests:** anchored to IST (UTC+05:30); weeks start on Monday. Quest claims are idempotent. `awardDailyQuests` auto-awards completed quests and returns `{xpAwarded, status}`.
- **Achievements:** unlocked from real events and returned with newly unlocked badges so the frontend can celebrate.

## Data notes

- Datasets live in `../Data/*.json` and are never modified by the API.
- The current import contains 510 questions across 8 sessions / 6 years, 17 subject labels, 476 topic labels, 655 answer-key rows, 510 explanations and 70 diagram descriptions (no diagram image files).
- Diagram `filePath` is null; diagrams are rendered as source descriptions.
- Subject labels and some topic codes are not globally consistent in the source data (for example, one topic code appears under two subjects) and are deliberately not merged automatically.
- Deleting a user cascades through progress, attempts, XP transactions, bookmarks, notes, planner tasks, mock tests and achievements via the Prisma schema relations.

## Tests

```bash
npm test             # Jest unit suites
npm run type-check
npm run build
```

The Jest suites cover the evaluation engine and gamification helpers. The live API smoke suite (`npm run smoke`) exercises the full HTTP surface against a running server and database: it registers throwaway `smoke_*` / `smoke_admin_*` accounts, promotes the throwaway admin directly in the database, and deletes only those throwaway accounts afterwards — real users (including the configured `ADMIN_EMAIL` account) are never modified.

## License

MIT
