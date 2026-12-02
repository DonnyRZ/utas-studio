import { cp, mkdir, access, lstat } from 'node:fs/promises';

// CI has already built and pruned this dependency tree. Never install/build on the VPS.
const output = 'runtime';
try { await access(output); throw new Error('runtime already exists; use a fresh checkout'); }
catch (error) { if (error.code !== 'ENOENT') throw error; }
await mkdir(output);
await cp('.next/standalone', output, { recursive: true, dereference: true });
await cp('.next/static', `${output}/.next/static`, { recursive: true });
await cp('public', `${output}/public`, { recursive: true });
await cp('node_modules', `${output}/node_modules`, { recursive: true, dereference: true });
await cp('build/ops', `${output}/ops`, { recursive: true });
await cp('drizzle', `${output}/drizzle`, { recursive: true });
await cp('infra/deploy/worker-health.mjs', `${output}/ops/worker-health.mjs`);
for (const path of ['server.js', 'ops/worker.mjs', 'ops/migrate.mjs', 'ops/cancel-rollback.mjs']) {
  if (!(await lstat(`${output}/${path}`)).isFile()) throw new Error(`Missing runtime file: ${path}`);
}
