const { pool, withTransaction } = require('../config/db');
const logger = require('../config/logger');
const { ROLES, SESSION_STATUS } = require('../models/constants');
const attendance = require('../repositories/attendanceRepository');
const offerings = require('../repositories/offeringRepository');
const policies = require('../repositories/policyRepository');
const requests = require('../repositories/requestRepository');
const { scopeOf } = require('./accessService');
const alerts = require('./alertService');
const attendanceService = require('./attendanceService');
const audit = require('./auditService');
const notifications = require('./notificationService');
const studentService = require('./studentService');
const { badRequest, conflict, forbidden, notFound } = require('../utils/errors');

// PENDING (faculty decide) > ESCALATED (the HOD decides) > APPROVED or REJECTED. A request escalates
// once: passed on by faculty, by a job when nobody decides, or by the student after a rejection.

const DAY = 86_400_000;
const isOpen = (r) => r.status === 'PENDING' || r.status === 'ESCALATED';
const invalid = (field, message) => badRequest('VALIDATION_ERROR', message, [{ field, message }]);
const isAdmin = (ctx) => ctx.user.roles.includes(ROLES.ADMIN);

/** Faculty of the course decide pending requests, the department's HOD escalated ones unless they teach the course. */
async function mayDecide(client, ctx, request) {
  if (!isOpen(request)) return false;
  if (isAdmin(ctx)) return true;
  const scope = await scopeOf(ctx, client);
  const teaches = scope.facultyId !== null && await offerings.isAssigned(client, request.offeringId, scope.facultyId, scope.today);
  return request.status === 'PENDING' ? teaches : !teaches && scope.departmentIds.includes(request.departmentId);
}

const policyOf = (client, ctx, request) => policies.findById(client, ctx.user.instituteId, request.policyId);
const mayAppeal = (request, policy) => request.status === 'REJECTED' && !request.escalatedAt
  && Date.now() <= request.decidedAt.getTime() + policy.correctionWindowDays * DAY;

// ---- Reading

const list = async (ctx, filters) => requests.list(pool, ctx.user.instituteId, await scopeOf(ctx), filters);
const listOwn = async (ctx, filters) => requests.list(pool, ctx.user.instituteId, null, { ...filters, studentId: (await studentService.ownProfile(ctx)).id });

async function findOwn(ctx, id, client = pool) {
  const student = await studentService.ownProfile(ctx, client);
  const request = await requests.findById(client, ctx.user.instituteId, id);
  if (request?.studentId !== student.id) throw notFound('Request');
  return request;
}
async function findAsStaff(ctx, id, client = pool) {
  const request = await requests.findById(client, ctx.user.instituteId, id, await scopeOf(ctx, client));
  if (!request) throw notFound('Request');
  return request;
}

async function get(ctx, id) {
  const request = await findAsStaff(ctx, id);
  const decide = request.semesterStatus !== 'CLOSED' && await mayDecide(pool, ctx, request);
  return { ...request, history: await requests.listHistory(pool, id), can: { review: decide, escalate: decide && request.status === 'PENDING' && !request.escalatedAt } };
}
async function getOwn(ctx, id) {
  const request = await findOwn(ctx, id);
  return {
    ...request, history: await requests.listHistory(pool, id),
    can: { cancel: isOpen(request), escalate: request.semesterStatus !== 'CLOSED' && mayAppeal(request, await policyOf(pool, ctx, request)) },
  };
}

async function getDocument(ctx, id, { own }) {
  await (own ? findOwn(ctx, id) : findAsStaff(ctx, id));
  const document = await requests.findDocument(pool, id);
  if (!document) throw notFound('Document');
  return document;
}

// ---- Creating

const SIGNATURES = [['application/pdf', '%PDF-'], ['image/png', '\x89PNG\r\n\x1a\n'], ['image/jpeg', '\xff\xd8\xff']];
/** The type comes from the content, not from what the browser claims. */
function readDocument(file) {
  const start = file.buffer.subarray(0, 8).toString('latin1');
  const contentType = SIGNATURES.find(([, signature]) => start.startsWith(signature))?.[0];
  if (!contentType) throw invalid('file', 'Attach a PDF, JPG or PNG file');
  // Browsers send the name as UTF-8, which multer reads as latin1.
  const name = Buffer.from(file.originalname, 'latin1').toString('utf8').replace(/[\p{Cc}"\\/]/gu, '_').slice(-200);
  return { fileName: name || 'document', contentType, content: file.buffer };
}

async function create(ctx, { sessionId, requestedStatus, reason }, file) {
  const student = await studentService.ownProfile(ctx);
  const document = file && readDocument(file);
  const id = await withTransaction(async (client) => {
    const found = await attendance.findRecordOf(client, sessionId, student.id);
    if (!found) throw notFound('Attendance record');
    // Locked, so the record cannot change between the check and the request.
    await attendance.lock(client, sessionId);
    const [record, session] = await Promise.all([
      attendance.findRecordOf(client, sessionId, student.id), attendance.findById(client, ctx.user.instituteId, sessionId)]);
    const offering = await offerings.findById(client, ctx.user.instituteId, session.offeringId);
    const policy = await policies.findById(client, ctx.user.instituteId, offering.policyId);
    if (session.status !== SESSION_STATUS.SUBMITTED) throw conflict('SESSION_CANCELLED', 'This class was cancelled and does not count.');
    if (session.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
    if (Date.now() > session.submittedAt.getTime() + policy.correctionWindowDays * DAY) {
      throw conflict('REQUEST_TOO_LATE', `A correction can be requested up to ${policy.correctionWindowDays} days after attendance is submitted.`);
    }
    if (requestedStatus === record.status) throw invalid('requestedStatus', 'You already have this status');
    attendanceService.ensureAllowed(policy, [requestedStatus]);
    if (document && !policy.allowDocuments) throw invalid('file', 'Documents are not accepted for this course');
    const latest = await requests.latestFor(client, record.id);
    if (latest && isOpen(latest)) throw conflict('REQUEST_OPEN', 'You already have an open request for this class.');
    if (latest?.status === 'REJECTED') throw conflict('REQUEST_REJECTED', 'Your request for this class was rejected. You can escalate that request to the HOD once.');

    const requestId = await requests.create(client, { recordId: record.id, studentId: student.id, existingStatus: record.status, requestedStatus, reason });
    if (document) await requests.addDocument(client, requestId, document);
    await requests.addHistory(client, { requestId, toStatus: 'PENDING', actorId: ctx.user.id, note: reason });
    await audit.record(client, ctx, {
      action: 'CORRECTION_REQUESTED', entityType: 'attendance_request', entityId: requestId, reason,
      newValue: { recordId: record.id, sessionId, existingStatus: record.status, requestedStatus, document: Boolean(document) },
    });
    await notifications.requestReceived(client, await requests.findById(client, ctx.user.instituteId, requestId));
    return requestId;
  });
  return getOwn(ctx, id);
}

// ---- Changing

/** Runs a change with the offering, the class and the request locked, in that order, and reads the request again. */
async function change(ctx, id, find, fn) {
  return withTransaction(async (client) => {
    const { offeringId, sessionId } = await find(ctx, id, client);
    await offerings.lockShared(client, offeringId);
    await attendance.lock(client, sessionId);
    await requests.lock(client, id);
    const request = await find(ctx, id, client);
    if (request.semesterStatus === 'CLOSED') throw conflict('SEMESTER_CLOSED', 'This semester is closed.');
    await fn(client, request);
    return request;
  });
}

/** The status change with its history and audit entry. ctx.user is missing when a job acts. */
async function move(client, ctx, request, toStatus, { note, action, instituteId }) {
  await requests.addHistory(client, { requestId: request.id, fromStatus: request.status, toStatus, actorId: ctx.user?.id, note });
  await audit.record(client, ctx, {
    action, entityType: 'attendance_request', entityId: request.id, reason: note, instituteId,
    oldValue: { status: request.status }, newValue: { status: toStatus },
  });
}

async function escalate(client, ctx, request, note, instituteId) {
  await requests.setEscalated(client, request.id);
  await move(client, ctx, request, 'ESCALATED', { note, action: 'CORRECTION_ESCALATED', instituteId });
  await notifications.requestEscalated(client, request);
}

const alreadyDecided = (request) => conflict('REQUEST_CLOSED', `This request was already ${request.status.toLowerCase()}.`);

async function review(ctx, id, { decision, note }) {
  const request = await change(ctx, id, findAsStaff, async (client, current) => {
    if (!isOpen(current)) throw alreadyDecided(current);
    if (!(await mayDecide(client, ctx, current))) {
      throw forbidden('NOT_REVIEWER', current.status === 'ESCALATED'
        ? 'Escalated requests are decided by the HOD of the department, or an administrator if the HOD teaches the course.'
        : 'Only faculty assigned to this course can decide this request.');
    }
    if (decision === 'APPROVED') {
      if (current.sessionStatus !== SESSION_STATUS.SUBMITTED) throw conflict('SESSION_CANCELLED', 'This class was cancelled, so there is nothing to correct.');
      await attendanceService.applyCorrection(client, ctx, {
        recordId: current.recordId, status: current.requestedStatus, policy: await policyOf(client, ctx, current), reason: `Correction request ${id}: ${note}`.slice(0, 1000),
      });
    }
    await requests.setDecision(client, id, { status: decision, userId: ctx.user.id, note });
    await move(client, ctx, current, decision, { note, action: `CORRECTION_${decision}` });
    await notifications.requestDecided(client, await requests.findById(client, ctx.user.instituteId, id));
  });
  if (decision === 'APPROVED') await alerts.checkSafely(request.offeringId);
  return get(ctx, id);
}

/** Faculty pass a request on to the HOD. */
async function passOn(ctx, id, { note }) {
  await change(ctx, id, findAsStaff, async (client, request) => {
    if (request.status !== 'PENDING') throw conflict('REQUEST_CLOSED', 'Only a request that waits for faculty can be passed on.');
    if (!(await mayDecide(client, ctx, request))) throw forbidden('NOT_REVIEWER', 'Only faculty assigned to this course can pass this request on.');
    await escalate(client, ctx, request, note);
  });
  return get(ctx, id);
}

/** The student asks the HOD to look at a rejected request again, once. */
async function appeal(ctx, id, { note }) {
  await change(ctx, id, findOwn, async (client, request) => {
    if (request.status !== 'REJECTED') throw conflict('NOT_REJECTED', 'Only a rejected request can be escalated.');
    if (request.escalatedAt) throw conflict('ALREADY_ESCALATED', 'This request was already escalated once. The decision is final.');
    if (!mayAppeal(request, await policyOf(client, ctx, request))) throw conflict('REQUEST_TOO_LATE', 'It is too late to escalate this request.');
    await escalate(client, ctx, request, note);
  });
  return getOwn(ctx, id);
}

async function cancel(ctx, id) {
  await change(ctx, id, findOwn, async (client, request) => {
    if (!isOpen(request)) throw alreadyDecided(request);
    await requests.setCancelled(client, id);
    await move(client, ctx, request, 'CANCELLED', { action: 'CORRECTION_CANCELLED' });
  });
  return getOwn(ctx, id);
}

/** Job: escalates requests nobody decided in time. Safe to run twice or on two servers at once. */
async function escalateOverdue() {
  let count = 0;
  for (const { id, instituteId } of await requests.listOverdue(pool)) {
    try {
      await withTransaction(async (client) => {
        await requests.lock(client, id);
        const request = await requests.findById(client, instituteId, id);
        if (request.status !== 'PENDING' || request.semesterStatus === 'CLOSED') return;
        await escalate(client, {}, request, 'Not decided in time', instituteId);
        count += 1;
      });
    } catch (err) {
      logger.error({ err, requestId: id }, 'could not escalate a request');
    }
  }
  return count;
}

module.exports = { list, listOwn, get, getOwn, getDocument, create, review, passOn, appeal, cancel, escalateOverdue };
