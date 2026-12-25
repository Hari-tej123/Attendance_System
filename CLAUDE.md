# CampusAttend

Attendance management for NITs. Read `docs/srs.md` (the specification), `docs/PLAN.md` (phases,
decisions, status) and `docs/SCHEMA.md` (database) before changing anything. Where they differ,
PLAN.md decisions override the SRS.

## Workflow

- Build one phase at a time. At the end: run the full test suite, fix failures, update
  `docs/PLAN.md`, commit, summarise how to try it, then stop and wait for the user.
- No stubs, TODOs or mock data in a phase called complete. Say plainly what is unfinished or untested.
- Ask before adding a major dependency not listed in PLAN.md, or departing from the SRS.
- Document every endpoint in `docs/API.md` in the same change.

## Stack

Node.js 26 LTS, Express, PostgreSQL 18, `pg` (no ORM), plain HTML/CSS/JS frontend served by
Express, JWT and bcrypt, Jest and Supertest, Docker Compose.

## Commands

Run from `backend/` unless noted.

| Command | Purpose |
|---|---|
| `docker compose up -d --build --wait` (repo root) | App (localhost:3080) and database |
| `npm run dev` | App with reload |
| `npm run migrate` | Apply migrations |
| `npm run create-admin` | Create the first admin |
| `npm run seed` | Fictional demo data; refuses to run in production |
| `npm test` | Full suite; needs `docker compose up -d --wait db-test` |
| `npm run test:e2e` | Playwright, UC-001 to UC-006 on desktop and phone sizes; uses installed Edge or Chrome (about 80 s) |
| `npm run perf` | Times every dashboard and report on 1.3 million records, then with 150 users at once (about 75 s) |
| `npm run lint` | ESLint |

## Conventions

- Layers: routes > middleware > controllers > services > repositories. Business rules only in
  services; SQL only in repositories, always parameterised.
- Services own transactions and pass the client to repositories.
- Backend is CommonJS; frontend is ES modules with no framework or build step.
- Every response: `{ success, data, error: { code, message, details }, meta }`.
- Applied migrations are never edited; add a new one.
- Store instants in UTC. Class dates are Asia/Kolkata; never derive "today" from the server's zone.
- Render user data with `textContent`, never `innerHTML`.
- Every screen has loading, empty and error states and works on a phone.
- Commit `.env.example`, never `.env`. Never log passwords, tokens or cookies.

## Core rules (never break these)

- Rosters come from individual course registrations, never from department, batch, section or semester.
- A session's roster is the students whose registration was active on the class date.
- Course and course offering are separate entities.
- One attendance record per student per session, enforced by a database constraint.
- One active registration per student per offering, enforced by a partial unique index.
- Attendance submission is one transaction: all records save or none do.
- Capacity checks lock the offering row. Lock order: offerings, students, session, records.
- Every attendance change needs a reason and writes old value, new value, user and time to the
  audit log in the same transaction.
- Authorise on the backend by role AND ownership: students see only their own data, faculty only
  assigned offerings, HODs only their department's offerings and their own students' attendance.
- Registration changes never silently create or delete past attendance.
- Percentages and predictions use integer arithmetic; compare `100*A < P*T`, never a rounded value.
  Zero countable classes shows "No classes yet".

## Good to know

- Tests clone a migrated template database per Jest worker, so test files run in parallel.
- A new permission needs a migration, a constant in `backend/src/models/constants.js` and a role grant.
- A new table with `updated_at` needs its own `trg_updated_at` trigger.
- Scheduled jobs (`backend/src/jobs`) start in `server.js`, never in `createApp`, and must be safe to run twice.
- Every record change goes through `saveRecord` in attendanceService, which writes the audit entry.
- Production files are in `deploy/`. The app there runs as database role `campus_app`; `scripts/migrate.js` grants its rights.
- `tests/security.test.js` walks every route; a new public or cross-role route must be added there on purpose.
- Port 3000 on the developer's machine belongs to another project; use 3080.
