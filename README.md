# CampusAttend

Attendance management for NITs, built around individual course registrations. The specification is
in [docs/srs.md](docs/srs.md) and the decisions and checks are in [docs/PLAN.md](docs/PLAN.md). It covers
logins, roles and the audit log; academic management, from students and courses
to registration and timetables; attendance; dashboards; and correction requests, notifications,
prediction, reports with CSV and Excel files, and QR check-in.

To run it on a server, follow [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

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

Fake people, created by the seed command. It refuses to run in production. The password for
everyone is `Campus-Demo-1`.

| Email | Role |
|---|---|
| `admin@nit.example` | Administrator |
| `hod.cse@nit.example`, `hod.ece@nit.example`, `hod.me@nit.example` | HOD and faculty |
| `faculty1@nit.example` to `faculty4@nit.example` | Faculty |
| `newfaculty@nit.example` | Faculty who must choose a new password at first login |
| `student1@nit.example` to `student66@nit.example` | Students, 11 per batch: CSE second year 1 to 11, CSE first year 12 to 22, then ECE and ME in the same order |

The current semester is finalised, with a published timetable and weeks of attendance. The seed
leaves the day it runs and the day before unmarked, so faculty have classes to mark. Some students,
such as `student3`, are below 75% in a course. Registration is open for the next
one, where Web Technologies has one seat left (try `student23`) and Robotics for All needs
approval by `faculty4`.

`student1` and `student2` have correction requests waiting for `faculty1`, and `hod.cse` has an
escalated one from `student3`.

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
docker compose exec app npm run create-admin -- --email you@institute.ac.in --name "Your Name"
```

## Develop

Needs Node.js 24 or later. Install packages with `npm ci` in `backend/`, copy
`backend/.env.example` to `backend/.env` and set `JWT_SECRET`. Stop the Docker app first
(`docker compose stop app`), as both use port 3080. Then, in `backend/`:

| Command | Purpose |
|---|---|
| `npm run dev` | Run with automatic restart, using the Docker database |
| `npm run migrate` | Apply new migrations |
| `npm test` | Full test suite; first run `docker compose up -d --wait db-test` |
| `npm run test:e2e` | The main use cases in a real browser, on desktop and phone sizes (about 80 s); needs `db-test` and Edge or Chrome |
| `npm run perf` | Time every dashboard and report on 1.3 million records, then with 150 people at once (about 75 s) |
| `npm run lint` | Check code style |

The API is described in [docs/API.md](docs/API.md) and the database in [docs/SCHEMA.md](docs/SCHEMA.md).
