# CampusAttend API

Base URL: `/api/v1`. JSON in and out. Covers phases 1 to 4; each phase adds its endpoints here.

## Conventions

Every response has the same shape:

```json
{ "success": true, "data": {}, "error": null, "meta": null }
{ "success": false, "data": null, "error": { "code": "...", "message": "...", "details": null }, "meta": null }
```

- **Login:** httpOnly, SameSite=Strict cookies. The access token lasts 15 minutes and the login 7 days.
- **CSRF:** every request except GET needs the header `X-CSRF-Token`, with the value from `GET /auth/csrf`.
- **Lists** take `page` (default 1) and `pageSize` (default 25, at most 100). `meta` holds
  `page`, `pageSize`, `total` and `totalPages`.
- **Validation errors** list `{ field, message }` in `details`. Unknown fields are refused.
- Times are UTC. Date filters mean days in India.

| Status | Codes |
|---|---|
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `WRONG_PASSWORD`, `BAD_REQUEST`, `UNREADABLE_FILE`, `INVALID_UPLOAD` |
| 401 | `UNAUTHENTICATED` (try refresh once), `SESSION_ENDED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `CSRF_INVALID`, `PASSWORD_CHANGE_REQUIRED`, `ACCOUNT_INACTIVE`, `CORE_COURSE`, `NO_STUDENT_PROFILE`, `NO_FACULTY_PROFILE` |
| 404 | `NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `CODE_TAKEN`, `OWN_ACCOUNT`, `LAST_ADMIN`, `ADMIN_PERMISSIONS`, `REFRESH_RACE`, `DUPLICATE`, `REFERENCE_CONFLICT`, `HOD_ROLE`, `PROFILE_REQUIRED`, and those listed under each section below |
| 413, 429 | `TOO_LARGE`, `TOO_MANY_ATTEMPTS` |
| 500, 503 | `INTERNAL_ERROR`, `DATABASE_UNAVAILABLE` |

## System

| Method | Path | Access | Purpose |
|---|---|---|---|
| GET | `/health` | Public | Whether the app can reach its database |

## Authentication

| Method | Path | Access | Body | Result |
|---|---|---|---|---|
| GET | `/auth/csrf` | Public | | `{ csrfToken }` |
| POST | `/auth/login` | Public | `email`, `password` | The user |
| POST | `/auth/refresh` | Refresh cookie | | New cookies. 409 `REFRESH_RACE`: another tab just refreshed; repeat the original request |
| POST | `/auth/logout` | Public | | Ends the session on the server |
| GET | `/auth/me` | Logged in | | The user: `id`, `email`, `fullName`, `roles`, `permissions`, `mustChangePassword` |
| POST | `/auth/change-password` | Logged in | `currentPassword`, `newPassword` (10 characters or more, 72 bytes or fewer) | The user; all other sessions end |

Login allows 5 failures per account and address, and 600 attempts per address, every 15 minutes.
While `mustChangePassword` is true, only `/auth` endpoints work.

## Users (permission `users.manage`)

| Method | Path | Body or query | Notes |
|---|---|---|---|
| GET | `/users` | `q`, `role`, `status`, paging | Searches name and email |
| POST | `/users` | `email`, `fullName` | Creates an administrator; students and faculty are created with their profiles. 201 with `{ user, temporaryPassword }`; the password is shown once |
| GET | `/users/:id` | | |
| PATCH | `/users/:id` | `email`, `fullName` | At least one |
| PATCH | `/users/:id/status` | `status`: `ACTIVE` or `INACTIVE` | Deactivating logs the user out at once |
| PUT | `/users/:id/roles` | `roles` | Replaces all roles. STUDENT and FACULTY need a matching profile. HOD changes only through `/hod-assignments` |
| POST | `/users/:id/reset-password` | | `{ temporaryPassword }`; logs the user out |

Admins cannot deactivate, reset or remove the admin role from their own account.

## Departments

| Method | Path | Permission | Body or query |
|---|---|---|---|
| GET | `/departments` | `departments.view` | `active` (`true` or `false`), paging |
| GET | `/departments/:id` | `departments.view` | |
| POST | `/departments` | `departments.manage` | `code`, `name` |
| PATCH | `/departments/:id` | `departments.manage` | Any of `code`, `name`, `isActive` |

## Roles (permission `roles.manage`)

| Method | Path | Body | Notes |
|---|---|---|---|
| GET | `/roles` | | `{ roles, permissions }` |
| PATCH | `/roles/:id/permissions` | `permissions` | Replaces the list. ADMIN always keeps `users.manage` and `roles.manage` |

## Audit log (permission `audit.view`)

| Method | Path | Query |
|---|---|---|
| GET | `/audit-logs` | `action`, `entityType`, `entityId`, `actorId`, `from`, `to` (YYYY-MM-DD, inclusive), paging |
| GET | `/audit-logs/actions` | None; lists the action names in use |

## Academic structure

GET needs `academics.view`; POST and PATCH need `academics.manage`. Each path has `GET /`,
`POST /`, `GET /:id` and `PATCH /:id`; PATCH takes any of the fields. Lists also take `q`.

| Path | Fields (\* optional) | List filters |
|---|---|---|
| `/programmes` | `departmentId`, `code`, `name`, `durationSemesters`; PATCH: `isActive` | `departmentId`, `active` |
| `/batches` | `programmeId`, `admissionYear`, `name`; PATCH: `isActive` | `programmeId`, `departmentId`, `active` |
| `/academic-years` | `name` (2026-2027), `startDate`, `endDate` | |
| `/semesters` | `academicYearId`, `term` (`ODD`, `EVEN`), `startDate`, `endDate`, `registrationOpensAt`\*, `registrationClosesAt`\*, `workingWeekdays`\* (1 is Monday), `status`\* (`PLANNED`, `ACTIVE`, `CLOSED`) | `academicYearId`, `status` |
| `/classrooms` | `code`, `building`\*, `capacity`\*; PATCH: `isActive` | `active` |
| `/class-types` | `code`, `name`; PATCH: `isActive` | `active` |

| Method | Path | Notes |
|---|---|---|
| GET, POST | `/semesters/:id/calendar` | `eventType` (`HOLIDAY`, `WORKING_DAY`, `EXAM_PERIOD`), `title`, `startDate`, `endDate`, `followsWeekday`\* |
| PATCH, DELETE | `/calendar-events/:id` | |

Class dates are `YYYY-MM-DD`. Registration times are ISO 8601 with an offset. A semester cannot
start earlier once it has registrations (`REGISTRATIONS_EXIST`).

## Students and faculty

HODs see only their own department.

| Method | Path | Permission | Body or query |
|---|---|---|---|
| GET | `/students` | `students.view` | `q`, `departmentId`, `programmeId`, `batchId`, `semesterNo`, `section`, `status`, paging |
| GET | `/students/:id` | `students.view` | |
| POST | `/students` | `students.manage` | `rollNumber`, `fullName`, `email`, `batchId`, `currentSemesterNo`, `section`\*. 201 with `{ student, temporaryPassword }` |
| PATCH | `/students/:id` | `students.manage` | Any of the above |
| POST | `/students/promote` | `students.manage` | `batchId`, `fromSemesterNo`. Moves the batch up one semester: `{ moved }` |
| GET | `/faculty`, `/faculty/:id` | `faculty.view` | `q`, `departmentId`, `status`, paging |
| POST | `/faculty` | `faculty.manage` | `facultyCode`, `fullName`, `email`, `departmentId`, `designation`, `linkExisting`\* (give an existing administrator a faculty profile). 201 with `{ faculty, temporaryPassword }` |
| PATCH | `/faculty/:id` | `faculty.manage` | Any of the profile fields |
| GET | `/hod-assignments` | `faculty.manage` | |
| POST | `/hod-assignments` | `faculty.manage` | `departmentId`, `facultyId`, `startDate`\*. Replaces the current HOD |
| POST | `/hod-assignments/:id/end` | `faculty.manage` | |

Codes: `ROLL_NUMBER_TAKEN`, `FACULTY_CODE_TAKEN`, `EMAIL_TAKEN`, `ALREADY_HOD`, `ALREADY_ENDED`.

## Courses and offerings

HODs see offerings of their department; faculty see the ones assigned to them. Others give 404.

| Method | Path | Permission | Body or query |
|---|---|---|---|
| GET | `/courses`, `/courses/:id` | `courses.view` | `q`, `departmentId`, `category`, `active`, paging |
| POST, PATCH | `/courses`, `/courses/:id` | `courses.manage` | `departmentId`, `code`, `name`, `credits`, `category`, `description`\*; PATCH: `isActive` |
| GET | `/course-offerings` | `offerings.view` | `q`, `semesterId`, `departmentId`, `courseId`, `status`, `finalized`, paging |
| GET | `/course-offerings/:id` | `offerings.view` | With `rules` and `assignments` |
| POST | `/course-offerings` | `courses.manage` | `courseId`, `semesterId`, `capacity`, and optional `departmentId`, `batchId`, `section`, `registrationOpensAt`, `registrationClosesAt`, `requiresApproval`, `deliveryMode`, `policyId` |
| PATCH | `/course-offerings/:id` | `courses.manage` | Any of those except course, semester and department; `status` (`ACTIVE`, `CANCELLED`) |
| PUT | `/course-offerings/:id/eligibility-rules` | `courses.manage` | `rules`: list of `category` with optional `departmentId`, `programmeId`, `batchId`, `semesterNo`, `section`. Replaces the list |
| POST | `/course-offerings/:id/faculty` | `courses.manage` | `facultyId`, `startDate`\*, `endDate`\* |
| POST | `/course-offerings/:id/faculty/:assignmentId/end` | `courses.manage` | `endDate`\*: the first day without access |

Categories: `CORE`, `OPEN_ELECTIVE`, `PROFESSIONAL_ELECTIVE`, `MINOR`, `HONORS`, `NPTEL`, `OTHER`. A
student is eligible if any rule matches. Without rules, an open elective is open to every other
department and any other course to nobody. Codes: `CAPACITY_IN_USE`, `OFFERING_IN_USE`,
`ALREADY_ASSIGNED`, `ALREADY_ENDED`, `SEMESTER_CLOSED`.

## Registrations

| Method | Path | Permission | Body or query |
|---|---|---|---|
| GET | `/registrations` | `registrations.view` | `q`, `offeringId`, `studentId`, `semesterId`, `status`, paging. HODs also see their own students in other departments' courses |
| POST | `/registrations` | `registrations.manage` | `offeringId`, `studentId`, `category`\*, `effectiveFrom`\*, `exceptionReason`\* |
| POST | `/registrations/bulk` | `registrations.manage` | `offeringId`, `studentIds`, `exceptionReason`\*. With `dryRun: true`: a preview of all eligible students and any problems |
| PATCH | `/registrations/:id` | `registrations.manage` | `category`, `effectiveFrom`, `exceptionReason` (required once finalised) |
| POST | `/registrations/:id/decision` | `registrations.decide` | `approve`, `note` (required to reject). Administrators and assigned faculty |
| POST | `/registrations/:id/withdraw` | `registrations.manage` | `reason`, `effectiveDate`\*: the first day off the roster, today or earlier |
| POST | `/registrations/finalize` | `registrations.manage` | `offeringIds`. All or none; `CANNOT_FINALIZE` while requests are pending |

| Code | Can an administrator override it with `exceptionReason`? |
|---|---|
| `NOT_ELIGIBLE`, `TIMETABLE_CONFLICT`, `FINALIZED` | Yes: `details.overridable` is true |
| `CAPACITY_FULL`, `DUPLICATE_REGISTRATION`, `DATES_OVERLAP`, `DATE_OUTSIDE_SEMESTER`, `STUDENT_INACTIVE`, `OFFERING_CANCELLED`, `SEMESTER_CLOSED` | No |

Bulk saves all students or none; `BULK_PROBLEMS` lists each problem in `details`. Other codes:
`ALREADY_DECIDED`, `NOT_REGISTERED`. Changing or ending a registration never changes attendance.

## Imports

`multipart/form-data` with one `file`: CSV (UTF-8) or .xlsx, up to 2 MB. Column names are in the
first row. `?dryRun=true` checks the file without saving. All rows are saved or none.

| Path (POST) | Permission | Columns (\* optional) | Rows |
|---|---|---|---|
| `/students/import` | `students.manage` | `roll_number`, `full_name`, `email`, `department_code`, `programme_code`, `admission_year`, `semester_no`, `section`\* | 1000 |
| `/faculty/import` | `faculty.manage` | `faculty_code`, `full_name`, `email`, `department_code`, `designation` | 1000 |
| `/registrations/import?semesterId=` | `registrations.manage` | `roll_number`, `course_code`, `section`\*, `department_code`\*, `category`\*, `effective_from`\* | 5000 |

Result: `{ totalRows, dryRun, errors, credentials }`. `credentials` holds temporary passwords, shown
once. A refused import is 409 `IMPORT_INVALID` with `{ row, field, code, message }` in `details`.

## Timetables

| Method | Path | Permission | Body or query |
|---|---|---|---|
| GET | `/timetables` | `timetable.view` | `semesterId`, `departmentId` |
| GET | `/timetables/:id` | `timetable.view` | With `slots` and `conflicts` (`type`, `blocking`, `message`) |
| POST | `/timetables` | `timetable.manage` | `semesterId`, `departmentId` |
| POST | `/timetables/:id/slots` | `timetable.manage` | `offeringId`, `classTypeId`, `weekday`, `startTime`, `endTime` (HH:MM), `classroomId`\*, `facultyId`\* (else everyone assigned), `effectiveFrom`\* |
| PATCH | `/timetables/:id/slots/:slotId` | `timetable.manage` | Any of those. Once published, the change starts on `changeFrom` (today by default) and earlier dates keep the old slot |
| POST | `/timetables/:id/slots/:slotId/remove` | `timetable.manage` | `endDate`\*. Deletes a draft slot; ends a published one |
| POST | `/timetables/:id/publish` | `timetable.manage` | |

Faculty, room and same-offering conflicts give 409 `TIMETABLE_CONFLICT` when publishing or changing a
published timetable. Shared students are only a warning. Other codes: `EMPTY_TIMETABLE`,
`ALREADY_PUBLISHED`.

## External learning (permission `external.manage`)

| Method | Path | Body or query |
|---|---|---|
| GET, POST, PATCH | `/external-courses`, `/external-courses/:id` | `provider`, `code`, `title`, `durationWeeks`\* |
| GET | `/external-enrolments` | `q`, `status`, paging |
| POST | `/external-enrolments` | `externalCourseId`, `rollNumber`, `semesterId` |
| POST | `/external-enrolments/:id/complete` | `completedOn`, `score`\*, `certificateNo`\* |
| POST | `/external-enrolments/:id/drop` | |

## Own data

The person always comes from the login, never from the request.

| Method | Path | Permission | Notes |
|---|---|---|---|
| GET | `/students/me` | `student.self` | Profile |
| GET | `/students/me/courses` | `student.self` | Registrations of every status |
| GET | `/students/me/available-offerings` | `student.self` | Open and eligible, with `seatsLeft` and `conflictsWith` |
| POST | `/students/me/registrations` | `student.self` | `offeringId`, `category`\*. Core courses are refused; also `REGISTRATION_CLOSED` |
| POST | `/students/me/registrations/:id/drop` | `student.self` | Until registration closes; not core courses |
| GET | `/students/me/timetable` | `student.self` | `semesterId`\*; the current semester by default |
| GET | `/students/me/external-courses` | `student.self` | |
| GET | `/faculty/me/courses` | `faculty.self` | Assigned offerings |
| GET | `/faculty/me/timetable` | `faculty.self` | `semesterId`\* |
| GET | `/students/me/attendance` | `student.self` | See below |
| GET | `/faculty/me/classes` | `faculty.self` | `date`\*, today by default. `{ date, notices, classes }`: scheduled and extra classes, each with its `session` or null |

`GET /students/me/attendance` returns one entry per course: `attended`, `total`, `percentage` (cut to
two decimals; null if no class counts), `standing` (`GOOD`, `WARNING`, `BELOW`, `NO_CLASSES`),
`requiredPercent`, `warningPercent`, `excluded` and `notRecorded`. Only submitted classes count, by the
offering's policy.

## Attendance

Viewing needs `attendance.view`: administrators see every class, HODs those of their department's
offerings, faculty those of their assigned offerings; others give 404. Changes need
`attendance.mark` and, except for administrators, an assignment to the offering today
(`NOT_ASSIGNED`).

| Method | Path | Body or query |
|---|---|---|
| GET | `/attendance/sessions` | `q`, `offeringId`, `semesterId`, `status` (`OPEN`, `SUBMITTED`, `CANCELLED`), `from`, `to`, paging |
| POST | `/attendance/sessions` | `offeringId`, `classDate`, `topic`\*, and either `slotId` or `classTypeId`, `startTime`, `endTime`. `confirmDay: true` accepts a holiday |
| GET | `/attendance/sessions/:id` | With `defaultMark`, `statuses` allowed by the policy, and `can`: what this user may do now |
| GET | `/attendance/sessions/:id/roster` | Students registered on the class date, with their record if there is one |
| GET | `/attendance/sessions/:id/records` | Saved records only |
| POST | `/attendance/sessions/:id/records` | `records`: `{ studentId, status }` for exactly the roster; `topic`\*. Saves all or nothing |
| PATCH | `/attendance/records/:id` | `status`, `reason` |
| POST | `/attendance/sessions/:id/missing-records` | `studentId`, `status`, `reason`: for a student registered after submission |
| POST | `/attendance/sessions/:id/cancel` | `reason`. Records are kept but never count |
| POST | `/attendance/sessions/:id/lock` | |
| POST | `/attendance/sessions/:id/unlock` | `reason`. Permission `attendance.unlock` (administrators) |

Statuses are `PRESENT`, `ABSENT`, `ON_DUTY` and `EXCUSED`.

| Code (409) | Meaning |
|---|---|
| `NOT_FINALIZED` | Registrations must be finalised first |
| `BACKDATE_LIMIT` | Too far back for faculty; an administrator can do it |
| `NOT_A_CLASS_DAY` | Holiday, exam period or non-working day; `details.confirmable` is true |
| `SESSION_EXISTS` | The course has a class at that time: `details.sessionId` |
| `ROSTER_MISMATCH` | `details.missing` and `details.unexpected` list student ids; nothing was saved |
| `ALREADY_SUBMITTED`, `NOT_SUBMITTED`, `SESSION_LOCKED`, `NOT_LOCKED`, `SESSION_CANCELLED`, `SEMESTER_CLOSED` | The class is not in a state that allows this |
| `EMPTY_ROSTER`, `NOT_ON_ROSTER`, `RECORD_EXISTS`, `NO_CHANGE` | |

## Attendance policies (permission `policies.manage`)

`GET` and `POST /attendance-policies`, `GET` and `PATCH /attendance-policies/:id`. Not paged.

Fields: `name`, `requiredPercent`, `warningPercent`, `defaultMark` (`PRESENT` or `ABSENT`),
`backdateLimitDays`, `lockAfterHours` (null: never), `isDefault`, `isActive` (PATCH), and `statuses`: how
`ON_DUTY` and `EXCUSED` count (`treatment`: `ATTENDED`, `NOT_ATTENDED`, `EXCLUDED`; `isEnabled`). An edit
recalculates open semesters at once. `POLICY_IN_USE`: a closed semester uses it, so its calculation
is fixed. `DEFAULT_POLICY`: there is always exactly one active default.

## Dashboards and statistics

All are for one semester: `semesterId`, or the current one if left out. `semester` is null when the
institute has none. Only submitted classes count, by each offering's policy. Percentages are cut to
two decimals and null when nothing counts. Lists are paged.

**Students** (`student.self`), always the student's own data:

| Method | Path | Query and result |
|---|---|---|
| GET | `/students/me/dashboard` | `semesterId`\*. `{ semester, courses, today: { notice, classes }, recent }` |
| GET | `/students/me/attendance/:offeringId` | `{ course, weekly, monthly }` |
| GET | `/students/me/attendance/history` | `offeringId`, `semesterId`, `from`, `to`, `status`, `exempt=true` (on duty and excused), paging. A `status` of null means not recorded; `isCancelled` classes never count |
| GET | `/students/me/attendance/calendar` | `month` (YYYY-MM). `{ month, classes, events }` |

**Staff looking at one student** (`attendance.view`): `GET /students/:id/attendance`
(`{ student, courses }`), `/students/:id/attendance/:offeringId`, `/history` and `/calendar`, as above.
Administrators see every course; HODs every course of their own department's students; otherwise only
courses the user oversees or teaches. A student with none gives 404.

**Courses** (`attendance.view`, limited to offerings the user may see; others give 404):

| Method | Path | Query and result |
|---|---|---|
| GET | `/faculty/me/dashboard` | `semesterId`\*. `{ semester, totals, courses }`. Permission `faculty.self` |
| GET | `/course-offerings/:id/statistics` | `{ semester, course, weekly, monthly }` |
| GET | `/course-offerings/:id/students` | `q`, `standing`, paging |
| GET | `/attendance/unsubmitted` | `semesterId`, `departmentId`, `offeringId`, `mine=true`, paging. Classes that ended without attendance; `sessionId` is set if the class was opened, `needsAdmin` if it is past the back-date limit |

**Departments** (`departments.monitor`). HODs see the departments they head (`NOT_HOD` if none at
present); another `departmentId` gives 403. Administrators see all, or one with `departmentId`.

| Method | Path | Query and result |
|---|---|---|
| GET | `/hod/dashboard` | `{ semester, totals, below: { enrolments, students }, weekly, monthly }` |
| GET | `/hod/courses` | `q`, paging |
| GET | `/hod/attendance` | `q`, `standing`, paging. One row per student and course, lowest first, including the department's own students in other departments' courses |
| GET | `/hod/defaulters` | `q`, paging. The same, below the requirement only |
| GET | `/hod/faculty-reports` | `q`, paging. `submitted`, `late` (after the day of class), `unsubmitted`, `lastSubmittedAt` |

**Institute** (`institute.monitor`): `GET /admin/dashboard` returns `people`, `totals`, `below`,
`departments`, `weekly`, `monthly` and `gaps`: `{ code, count, examples }` with
`DEPARTMENT_WITHOUT_HOD`, `OFFERING_WITHOUT_FACULTY`, `OFFERING_WITHOUT_STUDENTS`,
`OFFERING_WITH_REQUESTS`, `OFFERING_NOT_FINALIZED` or `OFFERING_NOT_SCHEDULED`.

`weekly` and `monthly` are lists of `{ startDate, classes, attended, total, percentage }`, oldest first.
Weeks start on Monday, and periods without classes are left out.
