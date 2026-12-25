/** What services need to know about the request, without depending on Express. */
module.exports = (req) => ({ user: req.user, requestId: req.id, ip: req.ip });
