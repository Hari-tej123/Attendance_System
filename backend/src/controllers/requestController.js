const notifications = require('../services/notificationService');
const qr = require('../services/qrService');
const reports = require('../services/reportService');
const requests = require('../services/requestService');
const contextOf = require('../utils/context');
const { ok, pageMeta } = require('../utils/respond');
const { send, sendPage } = require('./helpers');

const FILE_TYPES = { csv: 'text/csv; charset=utf-8', xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };

/** Always a download: the browser must never open an uploaded or exported file as a page of this site. */
const sendFile = (res, { fileName, contentType, content }) => res.attachment(fileName).type(contentType).send(content);

const document = (own) => async (req, res) => sendFile(res, await requests.getDocument(contextOf(req), req.valid.params.id, { own }));

const report = (name) => async (req, res) => {
  const { format, page, pageSize, ...filters } = req.valid.query;
  if (format !== 'json') {
    const file = await reports.exportFile(contextOf(req), name, format, filters);
    return sendFile(res, { ...file, contentType: FILE_TYPES[format] });
  }
  const { total, items, ...rest } = await reports.view(contextOf(req), name, filters, { page, pageSize });
  return ok(res, { ...rest, rows: items }, { meta: pageMeta({ page, pageSize }, total) });
};

module.exports = {
  own: {
    list: sendPage(requests.listOwn),
    get: send((ctx, { params }) => requests.getOwn(ctx, params.id)),
    create: send((ctx, { body }, req) => requests.create(ctx, body, req.file), 201),
    cancel: send((ctx, { params }) => requests.cancel(ctx, params.id)),
    escalate: send((ctx, { params, body }) => requests.appeal(ctx, params.id, body)),
    document: document(true),
  },
  staff: {
    list: sendPage(requests.list),
    get: send((ctx, { params }) => requests.get(ctx, params.id)),
    review: send((ctx, { params, body }) => requests.review(ctx, params.id, body)),
    escalate: send((ctx, { params, body }) => requests.passOn(ctx, params.id, body)),
    document: document(false),
  },
  notifications: {
    list: sendPage(notifications.list),
    unread: send((ctx) => notifications.unread(ctx)),
    read: send((ctx, { params }) => notifications.read(ctx, params.id)),
    readAll: send((ctx) => notifications.readAll(ctx)),
  },
  report,
  qr: {
    create: send((ctx, { params }) => qr.createCode(ctx, params.id), 201),
    stop: send((ctx, { params }) => qr.stop(ctx, params.id)),
    claims: send((ctx, { params }) => qr.listClaims(ctx, params.id)),
    claim: send((ctx, { body }) => qr.claim(ctx, body), 201),
  },
};
