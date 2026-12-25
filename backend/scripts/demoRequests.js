const { pool, withTransaction } = require('../src/config/db');
const users = require('../src/repositories/userRepository');
const alerts = require('../src/services/alertService');
const audit = require('../src/services/auditService');
const requests = require('../src/services/requestService');
const statistics = require('../src/services/statisticsService');

// A few correction requests in every state, in the courses of faculty1, and the low attendance
// warnings. Everything goes through the services, so the notifications are real too.

const REASONS = ['I came in five minutes late, after the roll call.', 'I was at the inter-NIT sports meet.', 'I was in class but my name was missed.', 'I had a medical appointment.', 'I was in the lab next door for the same course.'];
const DOCUMENT = { originalname: 'demo-letter.png', buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64') };

async function seedRequests(ctx, at) {
  await alerts.checkAll();
  const as = async (name) => {
    const { id, instituteId } = await users.findCredentialsByEmail(pool, at(name));
    return { user: { id, instituteId, roles: [name.startsWith('student') ? 'STUDENT' : 'FACULTY'] } };
  };
  const faculty = await as('faculty1');
  const taught = new Set((await statistics.facultyOverview(faculty, {})).courses.map((c) => c.offeringId));

  const afterwards = [
    null, // waits for faculty1
    null,
    (id) => requests.passOn(faculty, id, { note: 'Please check with the sports office.' }),
    (id) => requests.review(faculty, id, { decision: 'REJECTED', note: 'You were not in the room.' }),
    (id) => requests.review(faculty, id, { decision: 'APPROVED', note: 'Confirmed from the lab register.' }),
  ];
  let added = 0;
  for (let n = 1; n <= 66 && added < afterwards.length; n += 1) {
    const student = await as(`student${n}`);
    const { items } = await statistics.studentHistory(student, 'me', { status: 'ABSENT', page: 1, pageSize: 100 });
    const missed = items.find((r) => taught.has(r.offeringId) && r.canRequest);
    if (!missed) continue;
    const { id } = await requests.create(student,
      { sessionId: missed.sessionId, requestedStatus: added === 1 ? 'ON_DUTY' : 'PRESENT', reason: REASONS[added] }, added === 1 ? DOCUMENT : null);
    await afterwards[added]?.(id);
    added += 1;
  }
  await withTransaction((client) => audit.record(client, ctx, {
    action: 'DEMO_REQUESTS_SEEDED', entityType: 'institute', entityId: ctx.user.instituteId, newValue: { requests: added },
  }));
  return added;
}

module.exports = { seedRequests };
