# CampusAttend API

Base URL: `/api/v1`. JSON in and out. Covers phase 1; each phase adds its endpoints here.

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
| 400 | `VALIDATION_ERROR`, `INVALID_JSON`, `WRONG_PASSWORD`, `BAD_REQUEST` |
| 401 | `UNAUTHENTICATED` (try refresh once), `SESSION_ENDED`, `INVALID_CREDENTIALS` |
| 403 | `FORBIDDEN`, `CSRF_INVALID`, `PASSWORD_CHANGE_REQUIRED`, `ACCOUNT_INACTIVE` |
| 404 | `NOT_FOUND` |
| 409 | `EMAIL_TAKEN`, `CODE_TAKEN`, `OWN_ACCOUNT`, `LAST_ADMIN`, `ADMIN_PERMISSIONS`, `REFRESH_RACE`, `DUPLICATE`, `REFERENCE_CONFLICT` |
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
| POST | `/users` | `email`, `fullName`, `roles` | 201 with `{ user, temporaryPassword }`; the password is shown once |
| GET | `/users/:id` | | |
| PATCH | `/users/:id` | `email`, `fullName` | At least one |
| PATCH | `/users/:id/status` | `status`: `ACTIVE` or `INACTIVE` | Deactivating logs the user out at once |
| PUT | `/users/:id/roles` | `roles` | Replaces all roles |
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
