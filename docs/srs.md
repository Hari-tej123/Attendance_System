# SOFTWARE REQUIREMENTS SPECIFICATION (SRS)

# CampusAttend – NIT-Level Academic Attendance Management System

**Version:** 1.0  
**Date:** December 25, 2026  
**Document Status:** Initial Requirements Specification  
**Project Type:** Web-Based Academic Management System

---

# 1. INTRODUCTION

## 1.1 Purpose

CampusAttend is a centralized web-based academic attendance management system designed for National Institutes of Technology (NITs) and other higher educational institutions.

The system aims to digitize and simplify attendance management by providing separate interfaces for students, faculty members, Heads of Departments (HODs), and institute administrators.

Unlike basic attendance applications that assign the same subjects to every student in a department, CampusAttend supports individual course registration.

This is particularly important in NITs, where students may enroll in:

- Department-specific core courses.
- Open electives offered by other departments.
- Professional electives.
- Minor degree courses.
- Honors courses.
- NPTEL courses.
- Other institute-approved academic courses.

The system will automatically generate course-specific attendance rosters using finalized student course registrations.

The primary objective is to provide accurate attendance records, transparent attendance calculations, efficient faculty workflows, and institute-wide academic reporting.

## 1.2 Scope

CampusAttend will provide the following capabilities:

1. Institute and department management.
2. Student and faculty management.
3. Academic year and semester management.
4. Course and course offering management.
5. Individual student course registration.
6. Cross-department elective registration.
7. Faculty-course allocation.
8. Timetable management.
9. Lecture-wise attendance marking.
10. Student attendance dashboards.
11. Faculty attendance dashboards.
12. HOD and department-level analytics.
13. Attendance correction requests.
14. Attendance threshold notifications.
15. Attendance prediction.
16. Attendance reports and exports.
17. Audit logs and attendance history.
18. Optional QR-based attendance.

The initial implementation will support one institute. The architecture should allow future expansion to multiple institutes.

## 1.3 Intended Audience

This document is intended for:

- Project developers.
- Database designers.
- Backend developers.
- Frontend developers.
- Software testers.
- Institute administrators.
- Faculty representatives.
- Academic section representatives.
- Project evaluators.

## 1.4 Definitions and Terminology

| Term | Definition |
|---|---|
| Institute | NIT or other educational institution |
| Department | Academic department such as CSE, ECE, EEE |
| Batch | Group of students admitted in a particular year |
| Course | Academic subject such as DBMS or Mathematics |
| Course Offering | A specific instance of a course offered in a semester |
| Course Registration | Association between an individual student and a course offering |
| Core Course | Mandatory department-specific course |
| Open Elective | Course selected by students from other departments |
| Professional Elective | Optional specialization-related course |
| NPTEL | Online course offered through the NPTEL platform |
| Attendance Session | A particular lecture, laboratory or tutorial |
| RBAC | Role-Based Access Control |
| HOD | Head of Department |
| Audit Log | Record of important system activities |

---

# 2. OVERALL SYSTEM DESCRIPTION

## 2.1 Product Perspective

CampusAttend will operate as an independent academic attendance management platform.

It will contain four primary user interfaces:

1. Student Portal.
2. Faculty Portal.
3. HOD Portal.
4. Administrator Portal.

The application will use a centralized PostgreSQL database.

All interfaces will communicate with the backend through REST APIs.

The application will follow a modular monolithic architecture to simplify development, testing and deployment.

## 2.2 Product Objectives

The system must:

- Reduce manual attendance management.
- Eliminate duplicate attendance records.
- Support different course combinations for individual students.
- Simplify attendance marking for faculty.
- Provide transparent attendance calculations.
- Reduce errors in attendance records.
- Enable department-level monitoring.
- Support academic reporting.
- Maintain an auditable record of attendance modifications.

## 2.3 User Classes and Roles

### 2.3.1 Student

Students can:

- View their registered courses.
- View course-wise attendance.
- View lecture-wise attendance history.
- View attendance percentages.
- View attendance warnings.
- Calculate attendance requirements.
- Raise attendance correction requests.
- Track correction request status.
- View approved attendance exemptions.
- Download attendance reports.

Students cannot modify official attendance records directly.

### 2.3.2 Faculty

Faculty members can:

- View assigned courses.
- View their teaching timetable.
- Create attendance sessions.
- View registered students.
- Mark students present or absent.
- Use configurable default attendance.
- Modify attendance with a reason.
- View previous attendance sessions.
- View student attendance statistics.
- Download course attendance reports.
- Review student correction requests.

Faculty members cannot modify courses that are not assigned to them.

### 2.3.3 HOD

The HOD can:

- View department-level attendance.
- View all department courses.
- View course-wise attendance reports.
- Identify students below attendance thresholds.
- View faculty-wise attendance statistics.
- Monitor attendance correction requests.
- Review escalated attendance disputes.
- Generate department reports.

The HOD's access must be restricted to their authorized department unless additional institute-level permissions are granted.

### 2.3.4 Administrator

The administrator has institute-level administrative access.

The administrator can:

- Create departments.
- Create student and faculty accounts.
- Manage academic batches.
- Manage semesters.
- Create and configure courses.
- Create course offerings.
- Assign faculty members.
- Manage course registrations.
- Configure attendance policies.
- Import student and faculty data.
- Configure academic calendars.
- Manage institute-wide reports.
- Manage user permissions.
- View audit logs.

---

# 3. FUNCTIONAL REQUIREMENTS

Functional requirements describe what the system must do.

## 3.1 Authentication and Authorization Module

### FR-001: User Login

The system shall allow registered users to log in using their institute credentials.

### FR-002: Password Security

Passwords shall be stored using secure password hashing algorithms such as bcrypt.

Plain-text passwords must never be stored.

### FR-003: Role Identification

After successful authentication, the system shall identify the user's role.

Supported roles:

- STUDENT
- FACULTY
- HOD
- ADMIN

### FR-004: Role-Based Authorization

The system shall restrict access to resources according to the authenticated user's permissions.

### FR-005: Protected Routes

Unauthorized users shall not access protected pages or APIs.

### FR-006: Logout

Users shall be able to log out securely.

### FR-007: Account Management

Administrators shall be able to activate, deactivate and manage user accounts.

---

## 3.2 Institute and Academic Structure Module

### FR-008: Department Management

The administrator shall be able to create, update and deactivate departments.

Examples:

- Computer Science and Engineering.
- Electronics and Communication Engineering.
- Electrical Engineering.
- Mechanical Engineering.
- Civil Engineering.

### FR-009: Batch Management

The administrator shall be able to create academic batches using admission year and programme information.

### FR-010: Academic Year Management

The system shall support multiple academic years.

Example:

2026-2027.

### FR-011: Semester Management

The administrator shall be able to create odd and even semesters.

### FR-012: Academic Calendar

The administrator shall be able to configure:

- Semester start date.
- Semester end date.
- Holidays.
- Working days.
- Examination periods.
- Registration deadlines.

### FR-013: Student Management

The administrator shall be able to create and update student profiles.

Student information shall include:

- Student ID.
- Roll number.
- Name.
- Email.
- Department.
- Programme.
- Batch.
- Current semester.
- Section.
- Account status.

### FR-014: Faculty Management

The administrator shall be able to create and manage faculty profiles.

Faculty information shall include:

- Faculty ID.
- Name.
- Institute email.
- Department.
- Designation.
- Account status.

---

## 3.3 Course Management Module

### FR-015: Course Creation

The administrator shall be able to create courses.

Course information shall include:

- Course code.
- Course name.
- Credits.
- Course category.
- Description.
- Owning department.
- Course status.

### FR-016: Course Categories

The system shall support:

- CORE
- OPEN_ELECTIVE
- PROFESSIONAL_ELECTIVE
- MINOR
- HONORS
- NPTEL
- OTHER

### FR-017: Course Offering Creation

The administrator shall be able to create course offerings for specific academic semesters.

A course offering shall represent a particular course being conducted during a particular academic period.

### FR-018: Multiple Course Offerings

The same course may have multiple offerings across different semesters, batches or sections.

### FR-019: Cross-Department Courses

The system shall allow students from different departments to register for the same course offering when eligibility conditions permit.

### FR-020: Faculty Assignment

The administrator shall be able to assign one or multiple faculty members to a course offering.

### FR-021: Course Offering Configuration

Each offering shall support:

- Academic year.
- Semester.
- Offering department.
- Section or student group.
- Course capacity.
- Registration period.
- Faculty assignments.
- Course delivery mode.
- Attendance policy.

---

## 3.4 Individual Course Registration Module

This is one of the most important modules in CampusAttend.

### FR-022: Individual Student Registration

The system shall allow course registrations at the individual student level.

Students belonging to the same department and semester may have different registered courses.

### FR-023: Core Course Registration

Core courses may be assigned to eligible students through bulk registration.

### FR-024: Open Elective Registration

Students shall be able to select open electives offered by departments other than their own department.

### FR-025: Professional Elective Registration

The system shall support professional elective registration based on programme and departmental eligibility.

### FR-026: Minor and Honors Registration

The system shall support registrations for minor and honors programmes.

### FR-027: NPTEL Registration

The system shall support institute-recognized NPTEL course registrations.

Independent NPTEL courses that are not institute-supervised shall be maintained separately as external learning records.

### FR-028: Eligibility Validation

The system shall validate course eligibility before confirming registration.

### FR-029: Seat Capacity Validation

The system shall prevent registrations exceeding configured course capacity.

### FR-030: Duplicate Registration Prevention

A student shall not have multiple active registrations for the same course offering.

### FR-031: Course Withdrawal

Authorized users shall be able to withdraw students from courses while preserving registration history.

### FR-032: Registration Import

Administrators shall be able to import finalized course registrations through CSV or Excel files.

### FR-033: Registration Approval

The system shall support optional approval by authorized faculty or academic administrators.

### FR-034: Registration Modification

Authorized users shall be able to modify registrations within permitted registration periods or through an approved exception workflow.

### FR-035: Timetable Conflict Detection

The system should identify overlapping scheduled classes for a student's registered courses.

### FR-036: Enrollment Finalization

The administrator shall be able to finalize course registrations.

Once finalized, attendance rosters shall be generated using active registrations.

---

## 3.5 Timetable Management Module

### FR-037: Timetable Creation

Administrators shall be able to create timetables for course offerings.

### FR-038: Faculty Timetable

Faculty members shall be able to view their assigned classes.

### FR-039: Student Timetable

Students shall be able to view their personal timetable based on registered courses.

### FR-040: Class Types

The system shall support:

- Theory.
- Laboratory.
- Tutorial.
- Seminar.
- Other configurable class types.

### FR-041: Timetable Conflict Validation

The system should detect conflicts involving:

- Faculty members.
- Classrooms.
- Student groups.
- Course offerings.

### FR-042: Timetable Updates

Authorized administrators shall be able to modify class schedules.

Changes shall be recorded in the audit log.

---

## 3.6 Attendance Management Module

### FR-043: Attendance Session Creation

Faculty members shall be able to create attendance sessions for assigned course offerings.

### FR-044: Automatic Student Roster Generation

When an attendance session is created, the system shall retrieve students with active registrations for that course offering.

The system shall not generate the roster based solely on department or semester.

### FR-045: Attendance Marking

Faculty members shall be able to mark each registered student as:

- PRESENT
- ABSENT
- ON_DUTY
- EXCUSED

The final set of statuses and their effect on attendance shall be configurable by institute policy.

### FR-046: Default Attendance Configuration

The faculty interface shall support:

1. Default Present: Students are initially marked present; faculty marks absentees.
2. Default Absent: Students are initially marked absent; faculty marks attendees.

### FR-047: Attendance Submission

The system shall save attendance records for all eligible students in an attendance session.

### FR-048: Duplicate Prevention

The system shall prevent duplicate attendance records for the same student and attendance session.

### FR-049: Attendance Modification

Faculty members shall be able to modify submitted attendance according to configured permissions.

### FR-050: Modification Reason

Attendance modifications shall require a reason.

### FR-051: Attendance Session History

The system shall maintain attendance session history.

### FR-052: Attendance Session Cancellation

Authorized users shall be able to cancel attendance sessions with a reason.

Cancelled sessions shall not be counted as conducted classes.

### FR-053: Attendance Locking

The system should support configurable attendance locking after a specified period.

### FR-054: Multiple Faculty Support

Multiple authorized faculty members may be assigned to the same course offering.

### FR-055: Student Registration Validation

Attendance shall not be recorded for students who are not registered for the course offering, except through an explicitly authorized exception workflow.

---

## 3.7 Student Attendance Dashboard

### FR-056: Course-Wise Attendance

Students shall be able to view attendance separately for every registered course.

### FR-057: Attendance Percentage

The system shall calculate attendance percentages based on applicable attendance policies.

Basic calculation:

Attendance Percentage = (Attended Classes / Total Countable Classes) × 100

### FR-058: Attendance History

Students shall be able to view date-wise attendance history.

### FR-059: Attendance Calendar

The system should display attendance using a calendar interface.

### FR-060: Low Attendance Warnings

Students shall receive warnings when attendance falls below configured thresholds.

### FR-061: Attendance Prediction

Students shall be able to calculate the number of consecutive classes required to reach a target attendance percentage.

### FR-062: Missed Class Calculation

Students shall be able to calculate how many future classes they can miss without falling below a target attendance percentage.

### FR-063: Attendance Report

Students shall be able to download their attendance reports.

---

## 3.8 Faculty Dashboard

### FR-064: Assigned Course Listing

Faculty shall be able to view all assigned course offerings.

### FR-065: Course Attendance Statistics

Faculty shall be able to view:

- Total sessions.
- Course attendance percentage.
- Student-wise attendance.
- Students below the attendance threshold.

### FR-066: Attendance Session History

Faculty shall be able to view previously conducted attendance sessions.

### FR-067: Course Reports

Faculty shall be able to export attendance reports for assigned courses.

---

## 3.9 HOD Dashboard

### FR-068: Department Attendance Overview

The HOD shall be able to view department-wide attendance statistics.

### FR-069: Course-Level Reports

The HOD shall be able to view course-wise attendance.

### FR-070: Student Monitoring

The HOD shall be able to identify students below configured attendance thresholds.

### FR-071: Faculty Monitoring

The HOD shall be able to view faculty-wise attendance submission statistics.

### FR-072: Department Reports

The HOD shall be able to generate department attendance reports.

### FR-073: Escalated Correction Requests

The HOD shall be able to review correction requests escalated from faculty.

---

## 3.10 Attendance Correction Module

### FR-074: Student Correction Request

Students shall be able to submit attendance correction requests.

### FR-075: Request Details

A request shall include:

- Course.
- Attendance session.
- Existing attendance status.
- Requested status.
- Reason.
- Supporting document, if permitted.

### FR-076: Faculty Review

The assigned faculty member shall be able to approve or reject the request.

### FR-077: HOD Escalation

The system shall support escalation of unresolved requests.

### FR-078: Request History

Students shall be able to track request status.

### FR-079: Attendance Update

Approved requests shall update the official attendance record.

### FR-080: Audit Trail

Every approved modification shall be recorded in the audit log.

---

## 3.11 Notification Module

### FR-081: Low Attendance Notification

The system shall notify students when their attendance falls below configured thresholds.

### FR-082: Attendance Submission Notification

The system should notify students when attendance is submitted for a course.

### FR-083: Correction Request Notification

The system shall notify students about correction request decisions.

### FR-084: Faculty Notifications

Faculty shall receive notifications for pending attendance correction requests.

### FR-085: Configurable Notification Thresholds

Administrators shall be able to configure warning thresholds.

---

## 3.12 Reports and Analytics Module

### FR-086: Student Reports

The system shall generate individual student attendance reports.

### FR-087: Course Reports

The system shall generate course-wise attendance reports.

### FR-088: Department Reports

The system shall generate department-wise attendance reports.

### FR-089: Attendance Trend Analysis

The system should provide weekly and monthly attendance comparisons.

### FR-090: Defaulter Reports

The system shall identify students below attendance thresholds.

### FR-091: Export

Reports should support CSV and Excel downloads.

### FR-092: Date Filtering

Reports shall support filtering by academic year, semester, course and date range.

---

## 3.13 QR-Based Attendance Module (Advanced)

### FR-093: QR Generation

Faculty members shall be able to generate temporary QR codes for attendance sessions.

### FR-094: QR Expiration

QR codes shall expire after a configurable period.

### FR-095: Student Verification

Students shall authenticate before submitting a QR attendance claim.

### FR-096: Duplicate Scan Prevention

The system shall prevent multiple submissions by the same student for the same session.

### FR-097: Faculty Verification

Faculty shall be able to review and finalize QR-based attendance submissions.

### FR-098: QR Security

QR codes shall use secure, unpredictable session tokens.

A QR scan alone shall not be treated as conclusive proof of physical presence.

---

## 3.14 Audit and Administrative Module

### FR-099: Audit Logs

The system shall maintain logs of sensitive operations.

### FR-100: User Activity

The system shall record relevant administrative and faculty activities.

### FR-101: Attendance History

Previous attendance values shall remain available after authorized modifications.

### FR-102: Data Import Validation

The system shall validate imported student, faculty and course registration data.

### FR-103: Import Error Reporting

The system shall provide row-wise errors for invalid imports.

---

# 4. BUSINESS RULES

The following rules govern the core functioning of CampusAttend.

## BR-001: Individual Course Registration

Students shall be associated with courses through course registrations rather than direct department-to-course mapping.

## BR-002: Cross-Department Enrollment

A student may register for a course offered by another department if eligibility conditions are satisfied.

## BR-003: Course Offering Separation

A course and its semester-specific offering must be treated as separate entities.

## BR-004: Attendance Roster

The attendance roster shall be generated using active course registrations.

## BR-005: Attendance Authorization

Only assigned faculty members or explicitly authorized users may mark attendance.

## BR-006: Duplicate Attendance

Each student may have only one attendance record per attendance session.

## BR-007: Attendance Calculation

Attendance percentages shall be calculated from countable attendance records.

The treatment of ON_DUTY, EXCUSED and other statuses shall follow institute policy.

## BR-008: Cancelled Classes

Cancelled sessions shall not be included in attendance calculations.

## BR-009: Course Withdrawal

Withdrawn students shall not appear in future attendance rosters after the withdrawal becomes effective.

Historical records shall be retained.

## BR-010: Attendance Modification

Modifications shall require authorization and shall be recorded in the audit log.

## BR-011: Registration Changes

Adding or removing a student from a course shall not silently create or erase historical attendance.

## BR-012: Configurable Policies

Attendance thresholds and attendance calculation rules shall be configurable.

## BR-013: Academic Isolation

Records from one academic semester shall remain distinguishable from records belonging to other semesters.

## BR-014: Timetable Validation

The system should detect scheduling conflicts before finalizing timetables.

---

# 5. DATABASE REQUIREMENTS

The application shall use PostgreSQL as its primary relational database.

## 5.1 Core Database Tables

### Institute and Academic Structure

1. institutes
2. departments
3. programmes
4. batches
5. academic_years
6. semesters
7. academic_calendar

### User Management

8. users
9. students
10. faculty
11. roles
12. permissions

### Course Management

13. courses
14. course_categories
15. course_offerings
16. course_registrations
17. faculty_assignments

### Timetable

18. classrooms
19. timetable
20. timetable_slots

### Attendance

21. attendance_sessions
22. attendance_records
23. attendance_policies
24. attendance_requests
25. attendance_request_history

### Notifications and Auditing

26. notifications
27. audit_logs

### External Learning

28. external_courses
29. external_course_enrollments
30. external_course_completions

## 5.2 Important Database Relationships

- One institute may contain multiple departments.
- One department may contain multiple students.
- One department may own multiple courses.
- One course may have multiple course offerings.
- One academic semester may contain multiple course offerings.
- One student may register for multiple course offerings.
- One course offering may contain multiple students.
- One course offering may have multiple assigned faculty members.
- One course offering may contain multiple attendance sessions.
- One attendance session may contain multiple attendance records.
- One student may have multiple attendance records.
- One student may submit multiple correction requests.

## 5.3 Important Constraints

The database shall enforce:

1. Unique student roll numbers within the institute.
2. Unique faculty identifiers within the institute.
3. Unique course codes within their configured ownership scope.
4. Unique active student-course registrations.
5. Unique student attendance per attendance session.
6. Valid foreign-key relationships.
7. Valid attendance status values.
8. Valid academic semester relationships.
9. Valid faculty assignments.
10. Referential integrity for attendance history.

## 5.4 Database Transaction Requirements

Attendance submission shall use database transactions.

For example, if a faculty member submits attendance for 70 students, the system must avoid saving only a partial set of attendance records when an error occurs.

The operation should either complete successfully or roll back.

---

# 6. EXTERNAL INTERFACE REQUIREMENTS

## 6.1 User Interface

The application shall provide responsive web interfaces.

Supported interfaces:

- Student dashboard.
- Faculty dashboard.
- HOD dashboard.
- Administrator dashboard.

The UI should be usable on desktops, tablets and mobile browsers.

## 6.2 Software Interfaces

The system shall integrate with:

- PostgreSQL.
- Node.js runtime.
- Express.js backend.
- Browser-based frontend.
- Email notification service, when configured.
- CSV/Excel import and export utilities.

## 6.3 API Interface

The frontend shall communicate with the backend using REST APIs.

Data shall generally be exchanged in JSON format.

## 6.4 External NPTEL Interface

The initial version shall support manual or administrative registration of NPTEL course details.

Direct integration with NPTEL APIs shall only be implemented if an authorized and supported integration mechanism is available.

---

# 7. NON-FUNCTIONAL REQUIREMENTS

## 7.1 Performance

### NFR-001

Common dashboard requests should complete within 2 seconds under normal operating conditions.

### NFR-002

Attendance submission should complete within 3 seconds for a typical classroom roster under normal operating conditions.

### NFR-003

The system shall support pagination for large student and attendance lists.

### NFR-004

Database queries shall use appropriate indexes.

## 7.2 Security

### NFR-005

Passwords shall be securely hashed.

### NFR-006

Protected APIs shall require authentication.

### NFR-007

Role-based authorization shall be enforced on the backend.

### NFR-008

The system shall use HTTPS in production.

### NFR-009

The system shall validate and sanitize incoming data.

### NFR-010

Sensitive information shall not be exposed in application logs.

### NFR-011

The application shall protect against SQL injection and common web vulnerabilities.

### NFR-012

Attendance modifications shall be auditable.

## 7.3 Reliability

### NFR-013

The system shall prevent duplicate attendance records.

### NFR-014

Attendance submission shall support atomic database transactions.

### NFR-015

The database shall support regular backups.

### NFR-016

The application shall handle failures without corrupting attendance records.

## 7.4 Scalability

### NFR-017

The application shall support multiple departments and academic batches.

### NFR-018

The architecture shall allow future multi-institute deployment.

### NFR-019

Database queries shall remain efficient as attendance history grows.

### NFR-020

The application should support future integration with external academic systems.

## 7.5 Usability

### NFR-021

The application shall provide role-specific dashboards.

### NFR-022

Faculty shall be able to mark attendance with minimal interaction.

### NFR-023

Students shall be able to understand attendance percentages and warnings easily.

### NFR-024

The application shall provide clear validation and error messages.

## 7.6 Maintainability

### NFR-025

The backend shall follow modular architecture.

### NFR-026

Business logic shall be separated from database access.

### NFR-027

The application shall maintain consistent API response structures.

### NFR-028

The project shall maintain technical documentation.

## 7.7 Data Privacy

### NFR-029

Students shall only access their authorized academic records.

### NFR-030

Faculty shall only access assigned course information.

### NFR-031

Department-level access shall be restricted to authorized users.

### NFR-032

Student data shall not be exposed publicly.

### NFR-033

Production deployment shall follow applicable institutional data-protection policies.

---

# 8. SYSTEM ARCHITECTURE

## 8.1 Architectural Style

CampusAttend shall follow a modular monolithic architecture.

The application shall use:

- Frontend presentation layer.
- Backend API layer.
- Controller layer.
- Service layer.
- Repository layer.
- Database layer.

## 8.2 Proposed Technology Stack

| Component | Technology |
|---|---|
| Frontend | HTML |
| Styling | CSS |
| Frontend logic | JavaScript |
| Backend runtime | Node.js |
| Backend framework | Express.js |
| Database | PostgreSQL |
| Authentication | JWT |
| Password hashing | bcrypt |
| API architecture | REST |
| API testing | Postman |
| Version control | Git and GitHub |
| Containerization | Docker |
| Deployment | Render or equivalent |

## 8.3 Backend Project Structure

    backend/
    ├── src/
    │   ├── config/
    │   ├── models/
    │   ├── controllers/
    │   ├── services/
    │   ├── repositories/
    │   ├── routes/
    │   ├── middleware/
    │   ├── validators/
    │   ├── utils/
    │   ├── jobs/
    │   └── app.js
    │
    ├── tests/
    ├── migrations/
    ├── .env
    └── package.json

## 8.4 Architectural Responsibilities

**Routes:** Define application endpoints.

**Middleware:** Handle authentication, authorization and request processing.

**Controllers:** Handle HTTP requests and responses.

**Services:** Implement business rules and application logic.

**Repositories:** Execute database queries.

**Models:** Represent database entities and their structure.

**Validators:** Validate incoming request data.

**Jobs:** Handle scheduled notifications and background operations.

---

# 9. REST API REQUIREMENTS

The backend shall expose versioned REST APIs.

Base URL:

    /api/v1

## 9.1 Authentication APIs

| Method | Endpoint | Description |
|---|---|---|
| POST | /auth/login | Login |
| POST | /auth/logout | Logout |
| GET | /auth/me | Current user |
| POST | /auth/refresh | Refresh authentication |

## 9.2 Student APIs

| Method | Endpoint | Description |
|---|---|---|
| GET | /students/me | Student profile |
| GET | /students/me/courses | Registered courses |
| GET | /students/me/attendance | Attendance overview |
| GET | /students/me/attendance/:offeringId | Course attendance |
| GET | /students/me/timetable | Personal timetable |
| POST | /students/me/attendance-requests | Raise correction request |

## 9.3 Course APIs

| Method | Endpoint | Description |
|---|---|---|
| POST | /courses | Create course |
| GET | /courses | List courses |
| GET | /courses/:id | Course details |
| PATCH | /courses/:id | Update course |
| POST | /course-offerings | Create offering |
| GET | /course-offerings | List offerings |
| GET | /course-offerings/:id | Offering details |

## 9.4 Registration APIs

| Method | Endpoint | Description |
|---|---|---|
| POST | /registrations | Register student |
| GET | /registrations | List registrations |
| PATCH | /registrations/:id | Update registration |
| POST | /registrations/import | Import registrations |
| POST | /registrations/finalize | Finalize registrations |
| POST | /registrations/:id/withdraw | Withdraw registration |

## 9.5 Faculty APIs

| Method | Endpoint | Description |
|---|---|---|
| GET | /faculty/me/courses | Assigned courses |
| GET | /faculty/me/timetable | Faculty timetable |
| POST | /attendance/sessions | Create attendance session |
| GET | /attendance/sessions/:id | View session |
| POST | /attendance/sessions/:id/records | Submit attendance |
| PATCH | /attendance/records/:id | Modify attendance |
| GET | /attendance/sessions/:id/records | View attendance records |

## 9.6 HOD APIs

| Method | Endpoint | Description |
|---|---|---|
| GET | /hod/dashboard | Department overview |
| GET | /hod/courses | Department courses |
| GET | /hod/attendance | Department attendance |
| GET | /hod/defaulters | Attendance defaulters |
| GET | /hod/faculty-reports | Faculty statistics |

## 9.7 Correction APIs

| Method | Endpoint | Description |
|---|---|---|
| GET | /attendance-requests | View authorized requests |
| PATCH | /attendance-requests/:id/review | Review request |
| GET | /attendance-requests/:id | Request details |

## 9.8 Reports APIs

| Method | Endpoint | Description |
|---|---|---|
| GET | /reports/student | Student report |
| GET | /reports/course | Course report |
| GET | /reports/department | Department report |
| GET | /reports/attendance-trends | Attendance trends |

---

# 10. USE CASES

## UC-001: Student Login

**Actor:** Student

**Precondition:** Student has an active account.

**Main Flow:**

1. Student opens the application.
2. Student enters credentials.
3. Backend validates credentials.
4. Backend identifies the student role.
5. Student dashboard is displayed.

**Postcondition:** Student is authenticated.

## UC-002: Student Views Attendance

**Actor:** Student

**Precondition:** Student is authenticated and has registered courses.

**Main Flow:**

1. Student opens the attendance dashboard.
2. Backend retrieves active course registrations.
3. Backend retrieves attendance statistics for each course.
4. System calculates percentages.
5. Student views course-wise attendance.

**Postcondition:** Attendance information is displayed.

## UC-003: Faculty Marks Attendance

**Actor:** Faculty

**Precondition:** Faculty is assigned to the course offering.

**Main Flow:**

1. Faculty logs in.
2. Faculty opens an assigned course.
3. Faculty creates an attendance session.
4. Backend retrieves the registered student roster.
5. Faculty selects the default attendance setting.
6. Faculty marks the required students.
7. Faculty submits attendance.
8. Backend validates permissions and records.
9. Attendance is stored in a database transaction.
10. System confirms submission.

**Postcondition:** Attendance records are stored successfully.

## UC-004: Student Registers for Open Elective

**Actor:** Student

**Precondition:** Open elective registration is active.

**Main Flow:**

1. Student views available open electives.
2. Student selects a course offered by another department.
3. Backend validates eligibility.
4. Backend checks seat availability.
5. Backend checks timetable conflicts.
6. Student confirms registration.
7. System creates a course registration.

**Postcondition:** Student is enrolled in the selected offering.

## UC-005: Student Raises Attendance Correction Request

**Actor:** Student

**Precondition:** Attendance record exists.

**Main Flow:**

1. Student selects a course.
2. Student selects a particular attendance session.
3. Student enters the correction reason.
4. Student submits the request.
5. Faculty receives a notification.
6. Faculty reviews the request.
7. Faculty approves or rejects it.
8. System updates attendance if approved.
9. Audit history is maintained.

**Postcondition:** Request status is updated.

## UC-006: HOD Views Department Analytics

**Actor:** HOD

**Precondition:** HOD is authenticated and assigned to a department.

**Main Flow:**

1. HOD opens the dashboard.
2. Backend retrieves authorized department data.
3. System calculates course-wise attendance.
4. System identifies students below configured thresholds.
5. HOD views department analytics.

**Postcondition:** Department-level attendance statistics are displayed.

---

# 11. ATTENDANCE CALCULATION REQUIREMENTS

The system shall calculate attendance separately for each student and course offering.

Basic formula:

Attendance Percentage = (Attended Countable Classes / Total Countable Classes) × 100

Example:

A student attends 36 out of 45 countable classes.

Attendance = (36 / 45) × 100 = 80%.

## 11.1 Attendance Prediction

Let:

A = Classes attended.

T = Total countable classes.

P = Target attendance percentage expressed as a decimal.

Required consecutive classes:

N = Ceiling((P × T - A) / (1 - P))

Example:

- Classes attended = 36.
- Total classes = 45.
- Target = 75%.

The student currently has 80% attendance and therefore does not need additional classes to reach 75%.

For a student with 25 attended out of 40 classes:

N = Ceiling((0.75 × 40 - 25) / (1 - 0.75))

N = Ceiling(20) = 20.

The student must attend 20 consecutive countable classes to reach 75%.

The calculation shall account for the configured treatment of ON_DUTY and EXCUSED statuses.

---

# 12. DATA VALIDATION REQUIREMENTS

The application shall validate:

1. Student roll number format.
2. Faculty ID uniqueness.
3. Course code uniqueness.
4. Academic semester validity.
5. Course registration eligibility.
6. Course capacity.
7. Attendance session validity.
8. Faculty-course authorization.
9. Duplicate registrations.
10. Duplicate attendance records.
11. Attendance status validity.
12. Correction request eligibility.

Invalid requests shall return appropriate error responses.

---

# 13. TESTING REQUIREMENTS

The system shall undergo unit, integration, authorization and end-to-end testing.

## 13.1 Authentication Testing

- Valid student login.
- Invalid password.
- Inactive account login.
- Faculty access to student-only endpoints.
- Unauthorized API access.

## 13.2 Course Registration Testing

- Student registers for a core course.
- Student registers for an open elective from another department.
- Student registers for an NPTEL course.
- Duplicate registration attempt.
- Course capacity exceeded.
- Ineligible student registration.
- Course withdrawal.
- Timetable conflict.

## 13.3 Attendance Testing

- Faculty marks attendance for an assigned course.
- Faculty attempts to mark attendance for an unassigned course.
- Attendance for an unregistered student.
- Duplicate attendance submission.
- Default Present mode.
- Default Absent mode.
- Attendance correction.
- Cancelled attendance session.
- Concurrent attendance submissions.

## 13.4 Calculation Testing

- Attendance percentage with all classes attended.
- Attendance percentage with all classes missed.
- Zero countable classes.
- Attendance exactly at the configured threshold.
- Attendance below threshold.
- Attendance above threshold.
- Attendance after an approved correction.

## 13.5 Authorization Testing

- Student cannot access another student's records.
- Faculty cannot modify an unauthorized course.
- HOD cannot access another department's records.
- Administrator can access authorized institute-wide resources.

---

# 14. ACCEPTANCE CRITERIA

CampusAttend shall be considered ready for its first functional release when:

1. All four primary roles can authenticate successfully.
2. Administrators can create academic structures.
3. Courses and semester-specific offerings can be created.
4. Students can be registered for individual course offerings.
5. Open electives support cross-department registrations.
6. NPTEL course registrations can be represented.
7. Faculty can be assigned to course offerings.
8. Faculty can create attendance sessions.
9. Attendance rosters are generated using active registrations.
10. Attendance can be submitted without duplicate records.
11. Students can view course-wise attendance.
12. Attendance percentages are calculated correctly.
13. Faculty can review attendance history.
14. Students can submit correction requests.
15. Authorized users can approve corrections.
16. HODs can view department-level analytics.
17. Reports can be generated.
18. Unauthorized access is prevented.
19. Attendance changes are auditable.
20. Critical workflows pass integration tests.

---

# 15. ASSUMPTIONS AND DEPENDENCIES

## 15.1 Assumptions

1. The institute can provide authorized student and faculty records.
2. Course offerings are created for every academic semester.
3. Finalized student course registrations are available.
4. Faculty assignments are maintained by authorized administrators.
5. Attendance rules are configurable.
6. Users have access to internet-connected devices.
7. The institute approves the use of the application.

## 15.2 Dependencies

- PostgreSQL database availability.
- Node.js runtime.
- Express.js application server.
- Hosting infrastructure.
- Email service for notifications.
- Authorized academic data imports.
- Institute-approved attendance policies.

---

# 16. PROJECT DEVELOPMENT PHASES

## Phase 1: Foundation

- Requirements finalization.
- Database design.
- Authentication.
- Role-based authorization.
- Institute and department management.

## Phase 2: Academic Management

- Student management.
- Faculty management.
- Course management.
- Semester management.
- Course offerings.
- Individual student registrations.
- Faculty assignments.

## Phase 3: Attendance Engine

- Attendance session creation.
- Automatic roster generation.
- Attendance marking.
- Attendance calculations.
- Attendance history.

## Phase 4: Dashboards

- Student dashboard.
- Faculty dashboard.
- HOD dashboard.
- Administrator dashboard.

## Phase 5: Advanced Features

- Attendance correction requests.
- Notifications.
- Attendance prediction.
- Reports and analytics.
- QR-based attendance.

## Phase 6: Testing and Deployment

- Unit testing.
- Integration testing.
- Security testing.
- Performance testing.
- Docker configuration.
- Production deployment.
- Documentation.

---

# 17. FUTURE ENHANCEMENTS

The following capabilities may be introduced in future releases:

1. Multi-institute support.
2. Integration with existing institute ERP systems.
3. Automated timetable synchronization.
4. Authorized NPTEL integration.
5. Biometric attendance integration.
6. Smart-card attendance integration.
7. Mobile application.
8. Advanced attendance analytics.
9. Automated academic alerts.
10. Integration with examination and academic performance systems.

---

# 18. OUT OF SCOPE FOR VERSION 1.0

The following features are not mandatory for the initial release:

- Complete replacement of an institute's existing ERP.
- Examination management.
- Fee management.
- Hostel management.
- Library management.
- Payroll management.
- Automatic facial recognition.
- Direct integration with every external NPTEL service.
- Automated biometric hardware integration.

---

# 19. CONCLUSION

CampusAttend aims to provide a scalable and reliable academic attendance management platform for NITs and similar higher educational institutions.

Its central design principle is individual student-level course registration.

The system recognizes that students belonging to the same department and semester may have different academic schedules and course combinations.

By separating courses, course offerings, registrations, faculty assignments, attendance sessions and attendance records, CampusAttend can support core subjects, open electives, professional electives, minor programmes, honors courses and institute-recognized NPTEL courses.

The proposed modular architecture, relational database design, role-based access control and auditable attendance workflows provide a foundation for a practical institute-level application.

**End of Software Requirements Specification – Version 1.0.**