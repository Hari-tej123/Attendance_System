const attendance = require('../services/attendanceService');
const policyService = require('../services/policyService');
const { send, sendPage } = require('./helpers');

module.exports = {
  policies: {
    list: send((ctx) => policyService.list(ctx)),
    get: send((ctx, { params }) => policyService.get(ctx, params.id)),
    create: send((ctx, { body }) => policyService.create(ctx, body), 201),
    update: send((ctx, { params, body }) => policyService.update(ctx, params.id, body)),
  },
  day: send((ctx, { query }) => attendance.listDay(ctx, query)),
  list: sendPage(attendance.list),
  create: send((ctx, { body }) => attendance.create(ctx, body), 201),
  get: send((ctx, { params }) => attendance.get(ctx, params.id)),
  roster: send((ctx, { params }) => attendance.listStudents(ctx, params.id)),
  records: send((ctx, { params }) => attendance.listRecords(ctx, params.id)),
  submit: send((ctx, { params, body }) => attendance.submit(ctx, params.id, body), 201),
  addMissing: send((ctx, { params, body }) => attendance.addMissing(ctx, params.id, body), 201),
  updateRecord: send((ctx, { params, body }) => attendance.updateRecord(ctx, params.id, body)),
  cancel: send((ctx, { params, body }) => attendance.cancel(ctx, params.id, body)),
  lock: send((ctx, { params }) => attendance.lock(ctx, params.id)),
  unlock: send((ctx, { params, body }) => attendance.unlock(ctx, params.id, body)),
  own: send((ctx) => attendance.listOwn(ctx)),
};
