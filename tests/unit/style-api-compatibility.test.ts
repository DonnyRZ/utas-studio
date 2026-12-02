import { afterEach, expect, it, vi } from 'vitest';
import { api } from '../../src/features/studio/api';

afterEach(() => vi.unstubAllGlobals());
it('404 namespace gaya memberi pesan jelas tanpa mencoba endpoint generik', async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ error: 'Halaman tidak ditemukan.' }, { status: 404 }));
  vi.stubGlobal('fetch', fetch);
  await expect(api('styles/7/batches', 'POST', { topic: 'Topik', count: 3 })).rejects.toThrow(/Gaya atau batch ini belum tersedia/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch.mock.calls[0][0]).toBe('/api/styles/7/batches');
});
it('pesan API generik lama tetap dipertahankan', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ error: 'Batch tidak ditemukan.' }, { status: 404 })));
  await expect(api('batches/7')).rejects.toThrow('Batch tidak ditemukan.');
});
