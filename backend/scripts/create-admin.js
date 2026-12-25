const { parseArgs } = require('node:util');
const { pool } = require('../src/config/db');
const { createAdmin } = require('../src/services/setupService');
const { z, email, text } = require('../src/validators/common');

async function main() {
  const { values } = parseArgs({ options: { email: { type: 'string' }, name: { type: 'string' } } });
  const input = z.object({ email, name: text(200) }).safeParse(values);
  if (!input.success) {
    console.error('Usage: npm run create-admin -- --email admin@institute.example --name "Full Name"');
    process.exitCode = 1;
    return;
  }
  const password = await createAdmin({ email: input.data.email, fullName: input.data.name });
  console.log(`Administrator created: ${input.data.email}`);
  console.log(`Temporary password (shown once, must be changed at first login): ${password}`);
}

main().catch((err) => {
  console.error(`Could not create the administrator: ${err.message}`);
  process.exitCode = 1;
}).finally(() => pool.end());
