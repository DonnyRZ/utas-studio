import { PgBoss } from 'pg-boss';
import { databaseUrl, mode } from '../config';
import { pool } from '../db/client';
import { cancelRollbackJobs } from './rollback-jobs';

const boss = new PgBoss({ connectionString: databaseUrl, supervise: false, schedule: false,
  connectionTimeoutMillis: 5000, options: '-c lock_timeout=5000 -c statement_timeout=30000' });
boss.on('error', () => console.error('Antrean rollback belum siap.'));
try {
  await boss.start();
  const cancelled = await cancelRollbackJobs(pool, boss, mode);
  console.log(`Rollback queue settled: ${cancelled} incompatible job(s); saved drafts retained.`);
} catch (error) {
  console.error('Rollback queue settlement failed.', (error as { code?: string }).code ?? 'operation-failed');
  process.exitCode = 1;
} finally {
  await boss.stop({ graceful: false });
  await pool.end();
}
