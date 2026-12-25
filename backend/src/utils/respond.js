function ok(res, data = null, { status = 200, meta = null } = {}) {
  return res.status(status).json({ success: true, data, error: null, meta });
}

function fail(res, status, code, message, details = null) {
  return res.status(status).json({ success: false, data: null, error: { code, message, details }, meta: null });
}

const pageMeta = ({ page, pageSize }, total) => ({
  page, pageSize, total, totalPages: Math.ceil(total / pageSize),
});

module.exports = { ok, fail, pageMeta };
