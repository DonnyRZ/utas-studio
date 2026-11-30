import { stat } from 'node:fs/promises';

try {
  const file = await stat('/tmp/utas-worker-heartbeat');
  process.exitCode = Date.now() - file.mtimeMs < 45_000 ? 0 : 1;
} catch { process.exitCode = 1; }
