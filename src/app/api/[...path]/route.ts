import { z } from 'zod';
import { readJob } from '../../../server/db/jobs';
import { Problem } from '../../../server/errors';
import { batchesRoute } from '../../../server/http/batches';
import { readStudio } from '../../../server/http/studio';
import { sameOrigin } from '../../../server/http/validation';
import { librariesRoute } from '../../../server/http/style-libraries';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
const headers = { 'Cache-Control': 'no-store' };

async function api(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    sameOrigin(request);
    const { path } = await context.params;
    const [resource, ...parts] = path;
    let result;
    if (resource === 'state' && request.method === 'GET' && !parts.length) result = await readStudio();
    else if (['examples', 'analyze', 'blueprint'].includes(resource) && request.method !== 'GET') {
      throw new Problem(409, 'Pustaka gaya sudah diperbarui. Muat ulang aplikasi lalu pilih atau buat gaya di Gaya Penulisan. Contoh lama tetap tersimpan.');
    }
    else if (resource === 'batches') result = await batchesRoute(request, parts);
    else if (resource === 'styles') result = await librariesRoute(request, parts);
    else if (resource === 'jobs' && request.method === 'GET' && parts.length === 1 && z.uuid().safeParse(parts[0]).success) {
      result = await readJob(parts[0]);
    } else throw new Problem(404, 'Halaman tidak ditemukan.');
    return Response.json(result, { headers });
  } catch (error) {
    if (error instanceof Problem) return Response.json({ error: error.message }, { status: error.status, headers });
    const code = (error as { code?: string }).code;
    console.error('Utas Studio', code ?? (error instanceof Error ? error.message : error));
    return Response.json({ error: code === 'ECONNREFUSED' || code === '42P01'
      ? 'Database belum siap. Jalankan PostgreSQL dan migrasi.' : 'Ada gangguan. Coba lagi.' }, { status: 500, headers });
  }
}
export { api as GET, api as POST, api as PATCH, api as DELETE };
