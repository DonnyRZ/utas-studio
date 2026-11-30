import { afterEach, expect, it, vi } from 'vitest';

const query = vi.hoisted(() => vi.fn());
vi.mock('../../src/server/db/client', () => ({ pool: { query } }));
import { GET } from '../../src/app/api/health/route';

afterEach(() => { vi.unstubAllEnvs(); query.mockReset(); });
it('reports database readiness and the actual release without caching', async () => {
  vi.stubEnv('APP_REVISION', 'a'.repeat(40));
  query.mockResolvedValue({ rows: [{ ready: true }] });
  const response = await GET();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(await response.json()).toEqual({ status: 'ok', revision: 'a'.repeat(40) });
});
it.each([false, new Error('private connection details')])('rejects missing schema or database failure without leaking details', async (result) => {
  if (result instanceof Error) query.mockRejectedValue(result);
  else query.mockResolvedValue({ rows: [{ ready: result }] });
  const response = await GET();
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ status: 'unavailable' });
});
