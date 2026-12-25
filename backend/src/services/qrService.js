const QRCode = require('qrcode');
const config = require('../config');
const { pool, withTransaction } = require('../config/db');
const { SESSION_STATUS } = require('../models/constants');
const attendance = require('../repositories/attendanceRepository');
const offerings = require('../repositories/offeringRepository');
const qr = require('../repositories/qrRepository');
const attendanceService = require('./attendanceService');
const studentService = require('./studentService');
const { conflict } = require('../utils/errors');
const { today } = require('../utils/dates');
const { randomToken, sha256 } = require('../utils/tokens');

// A scan is only a claim: a code can be photographed and passed on. Claims never write attendance.
// They fill in the marking screen, and the faculty member checks and submits as usual.

const NOT_OPEN = {
  [SESSION_STATUS.SUBMITTED]: ['ALREADY_SUBMITTED', 'Attendance for this class was already submitted.'],
  [SESSION_STATUS.CANCELLED]: ['SESSION_CANCELLED', 'This class was cancelled.'],
};
function ensureOpen(session) {
  if (session.status !== SESSION_STATUS.OPEN) throw conflict(...NOT_OPEN[session.status]);
  if (session.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
}

/** A new code. Earlier ones run until they expire, so a scan at the moment of change still works. */
async function createCode(ctx, sessionId) {
  const token = randomToken();
  const result = await withTransaction(async (client) => {
    const { offeringId } = await attendanceService.getVisible(ctx, sessionId, client);
    await attendanceService.ensureCanMark(client, ctx, offeringId);
    await attendance.lock(client, sessionId);
    const session = await attendance.findById(client, ctx.user.instituteId, sessionId);
    ensureOpen(session);
    if (session.classDate !== today()) throw conflict('NOT_TODAY', 'QR codes work only on the day of the class.');
    const offering = await offerings.findById(client, ctx.user.instituteId, offeringId);
    const { qrTtlSeconds } = await attendanceService.getPolicy(client, ctx, offering);
    const expiresAt = await qr.createToken(client, { sessionId, tokenHash: sha256(token), ttlSeconds: qrTtlSeconds, userId: ctx.user.id });
    return { expiresAt, ttlSeconds: qrTtlSeconds };
  });
  // After the #, so the token never reaches a server log.
  const url = `${config.appUrl}/#/scan/${token}`;
  return { ...result, url, image: `data:image/svg+xml;base64,${Buffer.from(await QRCode.toString(url, { type: 'svg', margin: 2 })).toString('base64')}` };
}

async function stop(ctx, sessionId) {
  await withTransaction(async (client) => {
    const { offeringId } = await attendanceService.getVisible(ctx, sessionId, client);
    await attendanceService.ensureCanMark(client, ctx, offeringId);
    await qr.revokeTokens(client, sessionId);
  });
}

async function listClaims(ctx, sessionId) {
  await attendanceService.getVisible(ctx, sessionId);
  return qr.listClaims(pool, sessionId);
}

/** The logged-in student checks in. The database allows one claim per student and class. */
async function claim(ctx, { token }) {
  const student = await studentService.ownProfile(ctx);
  return withTransaction(async (client) => {
    const found = await qr.findToken(client, sha256(token));
    const expired = () => conflict('QR_EXPIRED', 'This code has expired or is not valid. Scan the one on the screen now.');
    if (!found) throw expired();
    // Submission takes the same lock, so nobody checks in to a class that was just submitted.
    await attendance.lock(client, found.sessionId);
    const session = await attendance.findById(client, ctx.user.instituteId, found.sessionId);
    if (!session) throw expired();
    ensureOpen(session);
    if (!(await qr.findToken(client, sha256(token))).isValid) throw expired();
    const roster = await attendance.listRoster(client, session.offeringId, session.classDate);
    if (!roster.some((r) => r.studentId === student.id)) throw conflict('NOT_ON_ROSTER', 'You are not registered for this class.');
    if (!(await qr.createClaim(client, { sessionId: session.id, studentId: student.id, tokenId: found.id }))) {
      throw conflict('ALREADY_CLAIMED', 'You have already checked in to this class.');
    }
    const { courseCode, courseName, section, classDate, startTime, endTime } = session;
    return { courseCode, courseName, section, classDate, startTime, endTime };
  });
}

module.exports = { createCode, stop, listClaims, claim };
