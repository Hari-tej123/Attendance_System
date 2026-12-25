# CampusAttend: build plan

Status: **all six phases complete, phase 6 awaiting review.**

IDs refer to [srs.md](srs.md): FR (functional), BR (business rule), NFR (non-functional). "Dec"
marks a project decision that is not in the SRS. A phase is complete only when its tasks are
ticked, the full test suite passes, this file is updated and the work is committed.

## Phase 1: Foundation

- [x] 1.1 Repository, `backend/` and `frontend/` layout, lint, `.env.example`, config validated at start-up. NFR-025, NFR-028
- [x] 1.2 Docker Compose: app, PostgreSQL and a separate test database. NFR-018
- [x] 1.3 Migration runner and the full schema in [SCHEMA.md](SCHEMA.md), with reference data. NFR-004, NFR-017, BR-003
- [x] 1.4 Request pipeline: response format, error handler, request IDs, validation, security headers, log redaction. NFR-009, NFR-010, NFR-011, NFR-024, NFR-026, NFR-027
- [x] 1.5 Login, logout, `me`, bcrypt, access token, rotating refresh token with reuse detection, CSRF, login rate limit. FR-001, FR-002, FR-006, NFR-005, NFR-006
- [x] 1.6 Forced password change on first login; `npm run create-admin`. Dec
- [x] 1.7 Role and permission middleware for users with several roles. FR-003, FR-004, FR-005, NFR-007
- [x] 1.8 Audit log service (same transaction as the change) and admin audit view. FR-099, FR-100, NFR-012
- [x] 1.9 User accounts: create, activate, deactivate, reset password, assign roles. FR-007
- [x] 1.10 Departments: create, update, deactivate. FR-008
- [x] 1.11 Screens: login, change password, app shell with role-based navigation, departments, users, roles, audit log, my account
- [x] 1.12 Seed, part 1: departments, admin, 8 faculty (3 are HODs). Dec
- [x] 1.13 Tests: SRS 13.1 except student-only endpoints (none exist until 2.21), token rotation and reuse, CSRF, rate limit, audit is append-only

## Phase 2: Academic management

- [x] 2.1 Programmes, batches, academic years, semesters. FR-009, FR-010, FR-011, BR-013
- [x] 2.2 Academic calendar: holidays, working days, exam periods, deadlines. FR-012
- [x] 2.3 Students and faculty, with paged lists and bulk move to the next semester. FR-013, FR-014, NFR-003
- [x] 2.4 HOD assignment and the reusable department-scope check. NFR-031, Dec
- [x] 2.5 Courses and categories. FR-015, FR-016
- [x] 2.6 Offerings and their configuration. FR-017, FR-018, FR-021, BR-003
- [x] 2.7 Faculty assignment, several per offering, with dates. FR-020, FR-054
- [x] 2.8 Eligibility rules. FR-019, FR-028, BR-002
- [x] 2.9 Registration core: one path for every source, with offering lock, capacity, duplicate and eligibility checks. FR-022, FR-029, FR-030, BR-001
- [x] 2.10 Bulk core registration with preview. FR-023
- [x] 2.11 Student self-registration: open and professional electives, minor, honors, NPTEL. FR-024, FR-025, FR-026, FR-027
- [x] 2.12 Approval, withdrawal, modification and the exception path. FR-031, FR-033, FR-034, BR-009, BR-011
- [x] 2.13 Finalisation, per offering or for many at once. FR-036
- [x] 2.14 External learning records, kept apart from registrations. FR-027
- [x] 2.15 CSV/Excel import of students, faculty and registrations: dry run, row-wise errors, all or nothing. FR-032, FR-102, FR-103
- [x] 2.16 Classrooms, class types, timetable, slots, publish. FR-037, FR-040, FR-042
- [x] 2.17 Conflict detection: faculty, room, student group (found through shared registrations), offering, individual student. FR-035, FR-041, BR-014
- [x] 2.18 Faculty and student timetables. FR-038, FR-039
- [x] 2.19 Screens for all of the above. NFR-024
- [x] 2.20 Seed, part 2: 60+ students, courses, cross-department elective, NPTEL, registrations, timetable. Dec
- [x] 2.21 Tests: SRS 13.2, faculty refused on student-only endpoints, two students competing for the last seat, import errors, re-registration after withdrawal

## Phase 3: Attendance engine

- [x] 3.1 Policies: thresholds and the treatment of each status. FR-045, BR-007, BR-012
- [x] 3.2 Create sessions from a timetable slot or as an extra class. FR-043, BR-005
- [x] 3.3 Roster by registration dates on the class date. FR-044, FR-055, BR-004, BR-009
- [x] 3.4 Submission in one transaction, with a full roster match. FR-047, FR-048, BR-006, NFR-013, NFR-014, NFR-016
- [x] 3.5 Editing with a reason; adding a missing record explicitly; old and new values kept. FR-049, FR-050, FR-101, BR-010, BR-011, NFR-012
- [x] 3.6 Automatic lock, manual lock, admin unlock. FR-053
- [x] 3.7 Cancellation with a reason. FR-052, BR-008
- [x] 3.8 Session history. FR-051, FR-066
- [x] 3.9 Calculation service: integer arithmetic, "No classes yet". FR-057, BR-007, BR-013
- [x] 3.10 Marking screen: roster of 70, Default Present or Absent, one tap to toggle, live count, one submit. FR-046, NFR-022
- [x] 3.11 Basic student course list with percentages. FR-056
- [x] 3.12 Seed, part 3: several weeks of attendance, some students below 75%. Dec
- [x] 3.13 Tests: SRS 13.3 (except correction requests) and 13.4 (correction by faculty edit), 36/45 = 80%, two faculty submitting together, failure midway through 70 students saves nothing

## Phase 4: Dashboards

- [x] 4.1 Student: overview, course detail, date-wise history, calendar, warnings, approved exemptions. FR-056, FR-058, FR-059, FR-060, NFR-021, NFR-023, NFR-029
- [x] 4.2 Faculty: assigned courses, statistics, students below threshold, sessions. FR-064, FR-065, FR-066, NFR-030
- [x] 4.3 HOD: department overview, courses, students below threshold, faculty submission statistics. FR-068, FR-069, FR-070, FR-071, NFR-031
- [x] 4.4 Admin: institute overview, unsubmitted classes, set-up gaps. NFR-021
- [x] 4.5 Weekly and monthly trends. FR-089
- [x] 4.6 Tests: SRS 13.5 in full, HOD access to own students in other departments' courses, query plans on large data. NFR-001, NFR-019, NFR-032

## Phase 5: Advanced

- [x] 5.1 Correction requests: submit, attach a document, review, history. FR-074, FR-075, FR-076, FR-078
- [x] 5.2 Escalation to the HOD, manual and automatic. FR-073, FR-077
- [x] 5.3 Approval updates the record and audit log in one transaction. FR-079, FR-080
- [x] 5.4 In-app notifications, optional email, scheduled jobs. FR-081, FR-082, FR-083, FR-084, FR-085
- [x] 5.5 Prediction: classes needed and classes that can be missed. FR-061, FR-062
- [x] 5.6 Student, course, department and defaulter reports with filters. FR-063, FR-067, FR-072, FR-086, FR-087, FR-088, FR-090, FR-092
- [x] 5.7 CSV and Excel export, safe against spreadsheet formula injection. FR-091
- [x] 5.8 QR attendance: short-lived tokens, claims, faculty review. FR-093, FR-094, FR-095, FR-096, FR-097, FR-098
- [x] 5.9 Tests: request flow and authorisation, 25/40 at 75% needs 20, P = 100, percentage after an approved correction, QR expiry and duplicate scans

## Phase 6: Hardening

- [x] 6.1 Security review: injection, XSS, CSRF, access to other users' data, dependency audit. NFR-009, NFR-010, NFR-011, NFR-032
- [x] 6.2 Load test on a full-size dataset: dashboards under 2 s, submission under 3 s. NFR-001, NFR-002, NFR-004, NFR-019
- [x] 6.3 End-to-end browser tests of UC-001 to UC-006, on desktop and phone sizes
- [x] 6.4 Production Docker image, HTTPS behind a proxy, health checks. NFR-008
- [x] 6.5 Backup and tested restore. NFR-015
- [x] 6.6 Deployment guide, data-protection notes, final README and API docs. NFR-020, NFR-028, NFR-033
- [x] 6.7 Check every acceptance criterion in SRS section 14

### Acceptance criteria (SRS section 14)

"Browser" is `backend/e2e/use-cases.spec.js`; the other names are files in `backend/tests`.

| # | Criterion | Checked by |
|---|---|---|
| 1 | All four roles can log in | Browser: UC-001, 003, 006 and the administrator test |
| 2 | Administrators create academic structures | `structure`; browser |
| 3 | Courses and semester offerings | `structure`, `registration` |
| 4 | Students registered per offering | `registration`, `import` |
| 5 | Open electives across departments | `registration`; browser: UC-004 |
| 6 | NPTEL registrations | `registration`; external records in `import` |
| 7 | Faculty assigned to offerings | `structure`, `attendance` |
| 8 | Faculty create class sessions | `attendance`; browser: UC-003 |
| 9 | Rosters from active registrations | `attendance` |
| 10 | No duplicate records on submission | `attendance`, including two submissions at once |
| 11 | Students see attendance by course | `statistics`; browser: UC-002 |
| 12 | Percentages are correct | `calculation`, `statistics` |
| 13 | Faculty review attendance history | `attendance` |
| 14 | Students send correction requests | `requests`; browser: UC-005 |
| 15 | Authorised users approve corrections | `requests`; browser: UC-005 |
| 16 | HODs see department analytics | `statistics`; browser: UC-006 |
| 17 | Reports | `reports`; browser: UC-006 |
| 18 | Unauthorised access is prevented | `security` (every route), `auth`, `admin`, `statistics` |
| 19 | Attendance changes are auditable | `attendance`, `requests`, `security` |
| 20 | Critical workflows pass integration tests | The full suite and the browser tests |

## Endpoints to add to SRS section 9

All under `/api/v1`. The SRS endpoints stay as written. `docs/API.md` documents every endpoint
from phase 1 onwards.

| Phase | Added endpoints |
|---|---|
| 1 | `POST /auth/change-password`, `GET /auth/csrf`, `/departments`, `/users` (with status, roles, reset-password), `GET /roles`, `PATCH /roles/:id/permissions`, `GET /audit-logs`, `GET /audit-logs/actions`, `GET /health` |
| 2 | `/programmes`, `/batches`, `/academic-years`, `/semesters`, `/semesters/:id/calendar`, `/students`, `/faculty`, `/hod-assignments`, `PATCH /course-offerings/:id`, `/course-offerings/:id/faculty`, `/course-offerings/:id/eligibility-rules`, `POST /students/promote`, `/calendar-events/:id`, `GET /students/me/available-offerings`, `POST /students/me/registrations` (and `/:id/drop`), `GET /students/me/external-courses`, `POST /registrations/bulk`, `POST /registrations/:id/decision`, `/students/import`, `/faculty/import`, `/external-courses`, `/external-enrolments`, `/classrooms`, `/class-types`, `/timetables` (with slots, publish; conflicts come with each timetable) |
| 3 | `/attendance-policies`, `GET /attendance/sessions`, `GET /attendance/sessions/:id/roster`, `POST /attendance/sessions/:id/cancel`, `/lock`, `/unlock`, `POST /attendance/sessions/:id/missing-records`, `GET /faculty/me/classes` (a day's classes) |
| 4 | `GET /admin/dashboard`, `/faculty/me/dashboard`, `/students/me/dashboard`, `/course-offerings/:id/statistics`, `/course-offerings/:id/students`, `/attendance/unsubmitted`, `/students/me/attendance/history`, `/students/me/attendance/calendar`, `/students/:id/attendance` (with `/history`, `/calendar`, `/:offeringId`) for staff |
| 5 | `/students/me/attendance-requests` (list, `/:id`, `/document`, `/cancel`, `/escalate`), `POST /attendance-requests/:id/escalate`, `GET /attendance-requests/:id/document`, `/notifications` (list, unread-count, read, read-all), `GET /students/me/attendance/:offeringId/prediction`, `GET /students/me/report`, `GET /reports/defaulters`, `?format=csv` or `xlsx` on every report, `/attendance/sessions/:id/qr` (with `/claims`), `POST /attendance/qr-claims` |

## Dependencies for approval

| Purpose | Package |
|---|---|
| Core | express, pg, jsonwebtoken, bcrypt, cookie-parser, helmet, express-rate-limit |
| Validation | zod |
| Migrations (plain SQL files) | node-pg-migrate |
| Logging | pino |
| Upload, CSV, Excel (phase 2) | multer, csv-parse, exceljs |
| Email, scheduled jobs, QR image (phase 5) | nodemailer, node-cron, qrcode |
| Development | jest, supertest, eslint, playwright (phase 6) |

## SRS contradictions and how they are resolved

1. **Course category.** FR-015 gives a course one category, but one course can be core for CSE and a minor for ECE. The category is stored per registration, and the course keeps a default. *(Q1)*
2. **Roster.** FR-044 uses registrations active now; BR-009 implies active on the class date. The class date decides. Dec
3. **Finalisation.** FR-036 builds rosters after finalisation; FR-044 does not mention it. *(Q2)*
4. **Statuses.** FR-045 wants configurable statuses; SRS 5.3 wants fixed valid values. The four names are fixed; whether each is enabled and how it counts is set by policy.
5. **Exemptions.** SRS 2.3.1 lets students view "approved exemptions", but no requirement creates them. *(Q3)*
6. **External courses.** FR-027 and SRS 5.1 require external learning records, but no phase or API covers them. Added as task 2.14; admins enter the data and students view it.
7. **Department of an offering.** FR-015 has an owning department and FR-021 an offering department. HOD scope uses the offering department.
8. **Student data.** FR-013 lists department, programme and batch separately, so they could disagree. Department and programme are derived from the batch.
9. **Target percentage.** SRS 11.1 uses a decimal and divides by zero at 100%. The whole-number formulas apply, with P = 100 handled separately. Dec
10. **Unregistered students.** FR-055 allows an exception workflow. The exception is an admin registration with a reason; attendance is never recorded without a registration.
11. **Timetable conflicts.** FR-035 and FR-041 say "should detect", and never say whether to block. *(Q4)*
12. **Deadlines.** FR-012 sets registration deadlines per semester, FR-021 per offering. The offering's dates win if set.
13. **Course code uniqueness.** SRS 5.3 says "within their configured ownership scope". Codes are unique across the institute, which imports need.
14. **Project layout.** SRS 8.3 has no frontend folder; one is added next to `backend/`. `models/` holds constants and row mapping, as there is no ORM. SRS 8.2 lists Postman; Jest and Supertest replace it.
15. **Phase order.** SRS section 16 leaves testing and Docker to phase 6; they start in phase 1. Dec

## Open questions

The recommended answer is used unless changed.

- **Q1.** Store the course category per registration? *Recommended: yes.*
- **Q2.** Block attendance until an offering's registrations are finalised? *Recommended: yes, with earlier classes entered afterwards. Faculty can go back 7 days; an admin can go back further.*
- **Q3.** What are "approved exemptions"? *Recommended: a list of the student's ON_DUTY and EXCUSED records, with no separate leave-approval workflow in v1.*
- **Q4.** What happens on a timetable conflict? *Recommended: faculty, room and same-offering conflicts block publishing. A student conflict blocks self-registration; an admin may override it with a reason.*
- **Q5.** Does a 3-hour lab count as one class or three? *Recommended: one session is one class. Changing this later alters percentages and the schema.*
- **Q6.** Who decides escalated requests? *Recommended: the HOD of the offering's department, or an admin if that HOD teaches the offering. A request escalates when faculty pass it on, after 3 days without a decision, or once by the student after a rejection.*
- **Q7.** When does attendance lock, and who can edit it then? *Recommended: 7 days after submission. After that, only an admin unlock or an approved correction changes it. Students can request a correction within 7 days of submission.*
- **Q8.** Can registrations change after finalisation? *Recommended: only by an admin, with a reason. There is no separate request-and-approve step.*

## Smaller defaults

Applied unless you object.

- **Registration start date:** the semester start if confirmed before finalisation, otherwise the confirmation date. An admin can set another date.
- **Withdrawal date:** today or earlier, never in the future. It is the first day off the roster.
- **Seats:** a pending request holds one. Nobody can exceed capacity; an admin raises it instead.
- **Students** may cancel or drop their own electives, but not core courses, until the deadline or finalisation.
- **Approvals:** an offering that needs approval is decided by its assigned faculty or an admin.
- **Open electives** exclude the offering department's own students unless a rule allows them.
- **Minor and honors** are registration categories only; there is no separate enrolment in a minor programme.
- **Lab groups** are separate offerings, each with its own registrations.
- **Substitute teachers** get a faculty assignment with an end date.
- **Policy edits** recalculate open semesters. A policy used by a closed semester must be copied, not edited.
- **Class on a holiday** is allowed after the faculty member confirms it.
- **Who can mark:** faculty assigned to the offering today, for any class within the back-date limit, so a new teacher can fill in a class their predecessor missed. Administrators can mark any class. HODs can only view, unless they teach it.
- **Unlocking** restarts the automatic lock period. A cancelled class cannot be restored; record it again instead.
- **Exam periods** are treated like holidays: a class needs confirmation.
- **Course and department percentages** include classes attended by students who later withdrew. Student lists and counts of students below the requirement include only students registered now.
- **Below required, for an HOD,** counts the department's courses and its own students in any course.
- **Classes without attendance** are timetabled classes that have ended with nothing recorded, and opened classes never submitted. A cancelled class is not one of them. They count for the faculty member the timetable names, or else for everyone assigned on that date.
- **Submissions** count for whoever submitted; a class an administrator submits counts for no faculty member.
- **Correction requests:** one open request per class. A withdrawn request can be sent again; a rejected one can only be escalated, once, within the correction period. Approval also works on a locked class. Administrators can decide any request.
- **Low attendance** is notified when a student drops below the warning level and again below the requirement, once per drop, after a minimum number of classes. It is checked after every change and once a night.
- **Email** is optional and off until `SMTP_URL` is set. Low attendance and correction requests are emailed; notices of submitted attendance stay in the app.
- **Reports** list students registered now, like the student lists. Every downloaded file is noted in the audit log.
- **QR codes** work only on the day of the class. A scan fills in the marking screen; attendance is saved only when faculty submit it. Sharing a photo of a code within its lifetime cannot be prevented, so faculty should check the scans.
- **Production** connects to the database as a restricted user, `campus_app`, which `migrate.js` sets up when `APP_DB_PASSWORD` is given.
- **Uploaded Excel files** may unpack to at most 30 MB and 100 columns, so a small file cannot fill the memory.
- **Browser tests** use the Edge or Chrome already installed; Playwright downloads nothing.
- **Login** is by institute email. There is no email password reset; an admin issues a temporary password.
- **Login rate limit** is by account and IP address, with a much higher limit per IP address, since a campus shares one.
- **Documents** are PDF, JPG or PNG up to 2 MB, stored in PostgreSQL so they are backed up with everything else.
- **Terms** are odd and even only, as in the SRS; there is no summer term.
- **Backend modules** use CommonJS, which Jest supports without experimental flags. The frontend uses ES modules.
