# Deploying CampusAttend

One Linux server with Docker runs everything: an HTTPS proxy (Caddy), the app, PostgreSQL and nightly
backups. The files are in [`deploy/`](../deploy). The `docker-compose.yml` in the main folder is for local
development only.

## Before you start

- A server with 2 or more CPU cores, 4 GB of memory and 40 GB of disk, with Docker Engine and the
  Compose plugin (2.24 or later). This is a starting point; see [Speed](#speed).
- A DNS name for it, such as `attendance.institute.example`.
- Ports 80 and 443 open to the people who will use it, and SSH only to administrators. Caddy gets a free
  certificate over these ports, so for that they must be reachable from the internet. For a campus-only
  server, use [your own certificate](#your-own-certificate).

## Install

```sh
git clone <repository address> campusattend
cd campusattend/deploy
cp .env.example .env
chmod 600 .env
```

Fill in `.env`. Create `DB_OWNER_PASSWORD`, `APP_DB_PASSWORD` and `JWT_SECRET` with
`openssl rand -hex 32`, each a different value. Keep a copy in the institute's password store.

```sh
docker compose up -d --build --wait
docker compose exec app node scripts/create-admin.js --email you@institute.example --name "Your Name"
```

The second command prints a temporary password once. Log in at your address, choose a new password, then
under **Setup** add departments, programmes, batches, the academic year and semester, and check the
attendance policy. Import students, faculty and registrations from CSV or Excel. The demo data command
refuses to run here.

### Your own certificate

Put `site.crt` and `site.key` in `deploy/certs/`, mount the folder in the `proxy` service
(`./certs:/certs:ro`) and add this line inside the braces of `Caddyfile`:

```
tls /certs/site.crt /certs/site.key
```

## How it is protected

- Only the proxy is reachable from outside. It redirects HTTP to HTTPS.
- The app connects as the database user `campus_app`. It can use the data, but cannot change tables, delete
  attendance records or alter the audit log, even if the app itself were broken into. The owner's
  password is used only by the `migrate` and `backup` services.
- The app container has a read-only file system and no special privileges.
- Logs hold request paths and user ids, never passwords, tokens, cookies or form contents.

Run one `app` container. Login limits are counted in its memory, so several would each count separately.
If another proxy or load balancer stands in front of Caddy, set Caddy's `trusted_proxies` and raise
`TRUST_PROXY_HOPS`; otherwise everyone seems to come from one address and shares its login limit.

## Backups

A backup is made at every start and every night at 02:30 India time, in `BACKUP_DIR` (default
`deploy/backups`), and kept for 30 days. `docker compose ps` shows the `backup` service as unhealthy when
the newest one is more than 26 hours old.

**Copy the folder to another machine every day.** Backups on the same disk do not survive its loss. They
contain personal data, so the copy needs the same protection as the server.

Once a month, check that the newest backup can be restored. This does not touch the live data:

```sh
docker compose exec backup sh /backup.sh check
```

To restore one:

```sh
docker compose stop app
docker compose exec backup sh /backup.sh restore campusattend-20270115-210001.dump
docker compose up -d --wait
```

The data it replaces stays as a database named `campusattend_before_…`. Remove it when you are sure:

```sh
docker compose exec db dropdb -U campus campusattend_before_20270116_043000
```

On a new server, install as above, copy the backup into `BACKUP_DIR` and restore it.

## Updates

```sh
git pull
docker compose exec backup sh /backup.sh now
docker compose up -d --build --wait
```

New migrations run before the new app starts. Going back to an older version means restoring the backup
you just made. For security updates of the base images, run every month:

```sh
docker compose build --pull
docker compose pull proxy db backup
docker compose up -d --wait
```

A new major version of PostgreSQL needs a backup and restore into an empty volume; do not just change the
image number.

## Looking after it

| Task | Command (in `deploy/`) |
|---|---|
| State of every service | `docker compose ps` |
| Errors in the app | `docker compose logs app \| grep '"level":50'` |
| Health check for a monitoring tool | `GET https://your-address/api/v1/health` |
| Change the app's database password or `JWT_SECRET` | Edit `.env`, then `docker compose up -d --wait`. A new `JWT_SECRET` logs everyone out |

An error page shows a request id; the same `requestId` is in the log. Changing `DB_OWNER_PASSWORD`
also needs `ALTER ROLE campus PASSWORD '…'` in the database first.

## Speed

Measured with `npm run perf` on a 12-core laptop, with test client, app and database sharing it, and
5,000 students, 300 courses and 1.3 million attendance records:

| | Result | Limit |
|---|---|---|
| Slowest page, one user | 1.3 s | 2 s |
| Pages with 150 people active at once | 95% within 1.1 s, slowest 3.2 s | 2 s |
| Submitting a class of 100, twelve at the same moment | slowest 2.7 s | 3 s |

The test database does not wait for the disk, so measure again on your own server. The institute-wide
overview is the heaviest page. If it becomes slow, give the database more memory first.

## Personal data

The system stores names, roll numbers, institute email addresses, course registrations, attendance,
reasons and documents given with correction requests (which can include medical details), and IP addresses
in the audit log. Before going live, the institute should:

- have its data-protection officer or legal office confirm the purpose, the notice to students and staff,
  and the duties under the Digital Personal Data Protection Act, 2023 and its own rules;
- decide how long attendance, documents and audit entries are kept. **CampusAttend never deletes them by
  itself**, and has no screen for deleting them;
- name who may hold the administrator role, and review the audit log regularly;
- turn off documents in **Setup > Attendance policies** if they are not needed;
- have a plan for a data breach: who is told, and how accounts are deactivated.

No data leaves the server, except emails when `SMTP_URL` is set and the certificate request for the site's
name.

## Other systems

Students, faculty and registrations can be imported as files, and reports exported as CSV or Excel.
Another system can also use the API in [API.md](API.md) with an account of its own; there are no separate
API keys.
