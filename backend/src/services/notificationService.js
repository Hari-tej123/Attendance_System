const config = require('../config');
const { pool } = require('../config/db');
const notifications = require('../repositories/notificationRepository');
const { notFound } = require('../utils/errors');

// Notifications are written in the transaction of the change they report, so there is never one
// without the other. Emails are sent later by a job (jobs/index.js).

const STATUS = { PRESENT: 'present', ABSENT: 'absent', ON_DUTY: 'on duty', EXCUSED: 'excused' };
// Attendance is submitted several times a day, so that one stays in the app.
const EMAILED = ['LOW_ATTENDANCE', 'REQUEST_RECEIVED', 'REQUEST_ESCALATED', 'REQUEST_DECIDED'];

const dateFormat = new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'UTC' });
const classText = ({ courseCode, classDate, startTime }) => `${courseCode}, ${dateFormat.format(new Date(`${classDate}T00:00:00Z`))} at ${startTime}`;

const send = (client, items) => (items.length ? notifications.insertMany(client, items.map((i) => ({
  ...i, emailStatus: config.smtpUrl && EMAILED.includes(i.type) ? 'PENDING' : 'NONE',
}))) : null);

/** Tells each student how they were marked. records: [{ studentId, status }] */
async function attendanceSubmitted(client, session, records) {
  const users = await notifications.userIdsOfStudents(client, records.map((r) => r.studentId));
  await send(client, records.map((r) => ({
    userId: users.get(r.studentId), type: 'ATTENDANCE_SUBMITTED', title: `${session.courseCode}: marked ${STATUS[r.status]}`,
    body: `Your attendance for ${classText(session)} was recorded as ${STATUS[r.status]}.`,
    link: `#/my-attendance/${session.offeringId}`, dedupeKey: `submitted:${session.id}:${r.studentId}`,
  })));
}

/** alerts: [{ id, studentId, level, percentage }] */
async function lowAttendance(client, course, alerts) {
  const users = await notifications.userIdsOfStudents(client, alerts.map((a) => a.studentId));
  await send(client, alerts.map((a) => ({
    userId: users.get(a.studentId), type: 'LOW_ATTENDANCE',
    title: a.level === 'CRITICAL' ? `Low attendance in ${course.courseCode}` : `Attendance in ${course.courseCode} is close to the limit`,
    body: `Your attendance in ${course.courseCode} ${course.courseName} is ${a.percentage}%. ${course.requiredPercent}% is required.`,
    link: `#/my-attendance/${course.offeringId}`, dedupeKey: `low:${a.id}`,
  })));
}

const requestText = (r) => `${r.studentName} (${r.rollNumber}) asks for ${STATUS[r.requestedStatus]} instead of ${STATUS[r.existingStatus]} in ${classText(r)}.`;

async function requestReceived(client, request) {
  const users = await notifications.facultyOf(client, request.offeringId);
  await send(client, users.map((userId) => ({
    userId, type: 'REQUEST_RECEIVED', title: `Correction request in ${request.courseCode}`, body: requestText(request),
    link: `#/requests/${request.id}`, dedupeKey: `request:${request.id}:received:${userId}`,
  })));
}

async function requestEscalated(client, request) {
  const users = await notifications.escalationReviewers(client, request.offeringId);
  await send(client, users.map((userId) => ({
    userId, type: 'REQUEST_ESCALATED', title: `Escalated request in ${request.courseCode}`, body: requestText(request),
    link: `#/requests/${request.id}`, dedupeKey: `request:${request.id}:escalated:${userId}`,
  })));
}

async function requestDecided(client, request) {
  const users = await notifications.userIdsOfStudents(client, [request.studentId]);
  const outcome = request.status === 'APPROVED' ? 'approved' : 'rejected';
  // A rejected request can be escalated and decided once more, hence the decision time in the key.
  await send(client, [{
    userId: users.get(request.studentId), type: 'REQUEST_DECIDED', title: `Correction request ${outcome}`,
    body: `Your request for ${classText(request)} was ${outcome}. ${request.decisionNote}`.slice(0, 1000),
    link: `#/my-requests/${request.id}`, dedupeKey: `request:${request.id}:decided:${request.decidedAt.getTime()}`,
  }]);
}

const list = (ctx, filters) => notifications.list(pool, ctx.user.id, filters);
const unread = async (ctx) => ({ unread: await notifications.countUnread(pool, ctx.user.id) });

async function read(ctx, id) {
  if (!(await notifications.markRead(pool, ctx.user.id, id))) throw notFound('Notification');
  return unread(ctx);
}
async function readAll(ctx) {
  await notifications.markRead(pool, ctx.user.id);
  return unread(ctx);
}

module.exports = { attendanceSubmitted, lowAttendance, requestReceived, requestEscalated, requestDecided, list, unread, read, readAll };
