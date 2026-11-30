import { pool } from '../../../server/db/client';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET() {
  const headers = { 'Cache-Control': 'no-store' };
  try {
    const { rows } = await pool.query(`SELECT to_regclass('public.studio_jobs') IS NOT NULL
      AND EXISTS (SELECT FROM pg_extension WHERE extname='vector') AS ready`);
    if (!rows[0]?.ready) throw new Error('Database is not ready');
    return Response.json({ status: 'ok', revision: process.env.APP_REVISION ?? 'local' }, { headers });
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers });
  }
}
