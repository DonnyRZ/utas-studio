import type { Pool } from 'pg';
import type { PgBoss } from 'pg-boss';

/** Run only after both slot workers have stopped, before an older worker resumes. */
export async function cancelRollbackJobs(pool: Pool, boss: PgBoss, mode: 'demo' | 'live') {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL lock_timeout='5s'");
    await client.query("SET LOCAL statement_timeout='30s'");
    const { rows } = await client.query<{ id: string }>(`SELECT j.id FROM studio_jobs j
      LEFT JOIN batches b ON b.id=j.batch_id
      WHERE j.mode=$1 AND j.status IN ('queued','working')
        AND (b.style_context IS NOT NULL OR (j.kind='analyze' AND j.library_id IS NOT NULL))
      FOR UPDATE OF j`, [mode]);
    const ids = rows.map(row => row.id);
    if (ids.length) {
      await boss.cancel(`utas-studio-${mode}`, ids, {
        db: { executeSql: (query, params) => client.query(query, params) },
      });
      await client.query(`UPDATE studio_jobs SET status='failed',phase='Perlu dicoba lagi',
        error='Pembaruan aplikasi dibatalkan. Referensi dan draf yang tersimpan tetap aman. Coba lagi setelah pembaruan tersedia.'
        WHERE id=ANY($1::uuid[])`, [ids]);
    }
    await client.query('COMMIT');
    return ids.length;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally { client.release(); }
}
