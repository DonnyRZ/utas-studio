import { Pool } from 'pg';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, appendFile } from 'node:fs/promises';
import { join } from 'node:path';

if (!process.env.CI || !process.env.RUNNER_TEMP || !process.env.GITHUB_ENV
  || !new URL(process.env.DATABASE_URL).pathname.endsWith('_test')) throw Error('Disposable CI database required');
const admin = new Pool({ connectionString: process.env.DATABASE_URL });
try { await admin.query('CREATE DATABASE utas_studio'); }
finally { await admin.end(); }
const directory = await mkdtemp(join(process.env.RUNNER_TEMP, 'utas-smoke-'));
const files = { runtime: join(directory, 'api.env'), migrate: join(directory, 'migrate.env') };
for (const [kind, role] of [['runtime', 'utas_app'], ['migrate', 'utas_owner']]) {
  const url = new URL(process.env.DATABASE_URL); url.pathname = '/utas_studio';
  url.username = role; url.password = randomBytes(32).toString('hex');
  await writeFile(files[kind], `DATABASE_URL=${url.href}\n${kind === 'runtime' ? 'UTAS_MODE=demo\nOPENAI_API_KEY=\n' : ''}`, { mode: 0o600 });
}
await appendFile(process.env.GITHUB_ENV, `SMOKE_RUNTIME_ENV=${files.runtime}\nSMOKE_MIGRATE_ENV=${files.migrate}\n`);
console.log('Disposable smoke database and private role configuration prepared.');
