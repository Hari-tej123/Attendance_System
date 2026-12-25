# CampusAttend

Attendance management for National Institutes of Technology (NITs). Class lists come from each
student's own course registrations, not from their department or section, so electives, minors and
NPTEL courses that mix students from several departments work like any other course.

All names and data in this repository are fictional.

## Features

- **Roles:** students, faculty, heads of department (HODs) and administrators. Each person sees only
  what their role and courses allow, and every change is written to an audit log.
- **Academic setup:** departments, programmes, batches, semesters, holidays, courses, eligibility
  rules, registration with seat limits and approval, and timetables with conflict checks.
- **Attendance:** mark a class of 70 with one tap per exception, on a phone if needed. Classes lock
  after 7 days, and every correction needs a reason. Optional QR check-in.
- **Dashboards and warnings:** percentages, trends, classes without attendance, and how many classes
  a student must attend or can miss for a target.
- **Correction requests** that escalate to the HOD, and notifications.
- **Files:** student, faculty and registration import from CSV or Excel; reports as CSV or Excel.

## Stack

Node.js and Express, PostgreSQL 18 through `pg` (no ORM), plain HTML, CSS and JavaScript with no build
step, JWT and bcrypt, Docker Compose. Tests use Jest, Supertest and Playwright.

| Folder | Contents |
|---|---|
| `backend/` | API, migrations, scripts and tests |
| `frontend/` | Pages, served by Express |
| `deploy/` | Production Compose files and backups |
| `docs/` | [Specification](docs/srs.md), [plan and decisions](docs/PLAN.md), [API](docs/API.md), [database](docs/SCHEMA.md), [deployment](docs/DEPLOYMENT.md) |

## Run it on your computer

Needs Docker Desktop. From this folder:

```powershell
docker compose up -d --build --wait
```

```powershell
docker compose exec app npm run seed
```

Open <http://localhost:3080>. If that port is taken, set `APP_PORT` first.

### Demo logins

These people are fictional, and so is all their data. The seed command creates them and refuses to
run in production. The password for everyone is `Campus-Demo-1`.

| Role | Name | Email |
|---|---|---|
| Administrator | Meenakshi Raghavan | `meenakshi.raghavan@campusattend.example` |
| HOD, Computer Science | Vasudha Kulkarni | `vasudha.kulkarni@campusattend.example` |
| Faculty | Nandini Krishnamurthy | `nandini.krishnamurthy@campusattend.example` |
| Student | Aarav Sharma | `aarav.sharma@campusattend.example` |

Every other login follows the same pattern; the full list is in
[backend/scripts/demoPeople.js](backend/scripts/demoPeople.js). Running the seed again changes nothing.

Things to try:

- **Marking:** the seed leaves the day it runs and the day before unmarked, so Nandini Krishnamurthy
  has classes to mark. There are also correction requests to decide, and an escalated one for Vasudha Kulkarni.
- **Low attendance:** `karthik.subramanian` is below 75% in a course.
- **Registration** is open for the next semester. Web Technologies has one seat left (try
  `pallavi.bisht`), and Robotics for All needs approval by `philip.varghese`.
- **First login:** `lalrinpuii.ralte` must choose a new password.

To start again with fresh demo data, run `docker compose down -v` (this deletes the local
CampusAttend database), then the two commands above.

### QR codes and email

QR codes hold the address in `APP_URL`, which is `http://localhost:3080` here, so a phone cannot open
them. The local setup also accepts connections only from this computer. To try a code, copy its
address or use it on a deployed server. Emails are sent only when `SMTP_URL` is set; see
`backend/.env.example`.

### Without demo data

Create the first administrator; the temporary password is printed once:

```powershell
docker compose exec app npm run create-admin -- --email you@institute.example --name "Your Name"
```

## Develop

Needs Node.js 24 or later. Install packages with `npm ci` in `backend/`, copy
`backend/.env.example` to `backend/.env` and set `JWT_SECRET`. Stop the Docker app first
(`docker compose stop app`), as both use port 3080. Then, in `backend/`:

| Command | Purpose |
|---|---|
| `npm run seed` | Add the fictional demo data; safe to run twice |
| `npm run dev` | Run with automatic restart, using the Docker database |
| `npm run migrate` | Apply new migrations |
| `npm test` | Full test suite; first run `docker compose up -d --wait db-test` |
| `npm run test:e2e` | The main use cases in a real browser, on desktop and phone sizes (about 80 s); needs `db-test` and Edge or Chrome |
| `npm run perf` | Time every dashboard and report on 1.3 million records, then with 150 people at once (about 75 s) |
| `npm run lint` | Check code style |

Migrations are SQL files in `backend/migrations`. The Docker app applies new ones each time it starts.

### Environment variables

Only the first two are required. Real values go in `.env` files, which Git ignores.

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | PostgreSQL connection |
| `JWT_SECRET` | Signs login tokens; at least 32 random characters |
| `NODE_ENV` | `development`, `test` or `production` |
| `PORT` | Port the app listens on |
| `APP_URL` | Address people open; used in QR codes and emails |
| `SMTP_URL`, `MAIL_FROM` | Email; nothing is sent without `SMTP_URL` |

[backend/.env.example](backend/.env.example) lists the rest, with their defaults. For a server, see
[deploy/.env.example](deploy/.env.example) and the [deployment guide](docs/DEPLOYMENT.md).
