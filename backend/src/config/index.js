const fs = require('node:fs');
const path = require('node:path');
const { z } = require('zod');

const envFile = path.join(__dirname, '../../.env');
if (process.env.NODE_ENV !== 'test' && fs.existsSync(envFile)) process.loadEnvFile(envFile);

const int = (fallback, min, max) => z.coerce.number().int().min(min).max(max).default(fallback);

const schema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: int(3000, 1, 65535),
  DATABASE_URL: z.string().min(1),
  JWT_SECRET: z.string().min(32, 'must be at least 32 characters'),
  ACCESS_TOKEN_TTL_MINUTES: int(15, 1, 60),
  SESSION_TTL_DAYS: int(7, 1, 30),
  BCRYPT_ROUNDS: int(12, 4, 15),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'silent']).default('info'),
  LOGIN_FAILURES_PER_ACCOUNT: int(5, 1, 1000),
  LOGIN_ATTEMPTS_PER_IP: int(600, 1, 100000),
  TRUST_PROXY_HOPS: int(0, 0, 10),
  APP_URL: z.url().default('http://localhost:3080').transform((v) => v.replace(/\/$/, '')),
  SMTP_URL: z.string().regex(/^(smtps?:\/\/|$)/, 'must start with smtp:// or smtps://').optional(),
  MAIL_FROM: z.string().min(3).default('CampusAttend <no-reply@localhost>'),
});

const parsed = schema.safeParse(process.env);
if (!parsed.success) {
  const problems = parsed.error.issues.map((i) => `  ${i.path.join('.')}: ${i.message}`);
  throw new Error(`Invalid configuration:\n${problems.join('\n')}`);
}
const env = parsed.data;
const isProduction = env.NODE_ENV === 'production';

if (isProduction && (env.JWT_SECRET.includes('do-not-use-in-production') || env.BCRYPT_ROUNDS < 10)) {
  throw new Error('Invalid configuration: development JWT_SECRET or weak BCRYPT_ROUNDS in production');
}

module.exports = {
  isProduction,
  port: env.PORT,
  databaseUrl: env.DATABASE_URL,
  jwtSecret: env.JWT_SECRET,
  accessTokenTtlMs: env.ACCESS_TOKEN_TTL_MINUTES * 60_000,
  sessionTtlMs: env.SESSION_TTL_DAYS * 86_400_000,
  bcryptRounds: env.BCRYPT_ROUNDS,
  logLevel: env.LOG_LEVEL,
  loginFailuresPerAccount: env.LOGIN_FAILURES_PER_ACCOUNT,
  loginAttemptsPerIp: env.LOGIN_ATTEMPTS_PER_IP,
  trustProxyHops: env.TRUST_PROXY_HOPS,
  appUrl: env.APP_URL,
  smtpUrl: env.SMTP_URL || null,
  mailFrom: env.MAIL_FROM,
};
