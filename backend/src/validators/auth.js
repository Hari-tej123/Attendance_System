const { z, email } = require('./common');

// bcrypt ignores everything after 72 bytes, so longer passwords are refused.
const newPassword = z.string().min(10, 'Use at least 10 characters')
  .refine((v) => Buffer.byteLength(v) <= 72, 'Use at most 72 characters');

module.exports = {
  newPassword,
  login: z.strictObject({ email, password: z.string().min(1, 'Required').max(200) }),
  changePassword: z.strictObject({ currentPassword: z.string().min(1, 'Required').max(200), newPassword }),
};
