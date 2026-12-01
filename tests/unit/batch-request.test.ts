import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ enqueue: vi.fn(), saveDraft: vi.fn() }));
vi.mock('../../src/server/config', () => ({ mode: 'live' }));
vi.mock('../../src/server/db/jobs', () => ({ enqueue: state.enqueue }));
vi.mock('../../src/server/db/batches', () => ({
  getBatch: async () => ({ drafts: [{ slot: 1, text: 'Teks semula.' }] }),
  readBatch: async () => ({}), saveDraft: state.saveDraft,
}));
import { batchesRoute } from '../../src/server/http/batches';

const request = (value: object, method = 'POST') => new Request('http://localhost/api/batches', {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
});
beforeEach(() => { state.enqueue.mockReset(); state.saveDraft.mockReset(); });

it.each([1, 7, 25, undefined])('menerima jumlah %s dan meneruskan target ke antrean', async count => {
  await batchesRoute(request({ topic: 'koki', count }), []);
  expect(state.enqueue).toHaveBeenCalledWith(expect.objectContaining({
    create: expect.objectContaining({ topic: 'koki', count: count ?? 25 }),
  }));
});
it.each([0, -1, 26, 1.5, '7', null])('menolak jumlah tidak valid %s sebelum antrean', async count => {
  await expect(batchesRoute(request({ topic: 'koki', count }), [])).rejects.toMatchObject({ status: 400 });
  expect(state.enqueue).not.toHaveBeenCalled();
});
it.each([':', ';', '—'])('menolak tanda baca %s pada edit draf', async punctuation => {
  await expect(batchesRoute(request({ text: 'Teks'+punctuation, previous: 'Teks semula.' }, 'PATCH'),
    ['1', 'drafts', '1'])).rejects.toMatchObject({ status: 400 });
  expect(state.saveDraft).not.toHaveBeenCalled();
});
