import { expect, it, vi } from 'vitest';
const state = vi.hoisted(() => ({ grade: vi.fn(), save: vi.fn() }));
vi.mock('../../src/server/config', () => ({ mode: 'demo' }));
vi.mock('../../src/server/db/jobs', () => ({ enqueue: vi.fn() }));
vi.mock('../../src/server/db/style-libraries', () => ({ snapshotStyle: vi.fn() }));
vi.mock('../../src/server/db/batches', () => ({ getBatch: async () => ({ topic: 'koki', drafts: [{
  slot: 1, text: 'Draf semula.', profile: 'Kreatif bebas', angle: '', device: '',
}] }), readBatch: async () => ({}), saveDraft: state.save }));
vi.mock('../../src/server/ai/colon-check', () => ({ reviewColons: state.grade, colonFailure: vi.fn() }));
import { batchesRoute } from '../../src/server/http/batches';

it('edit demo dengan titik dua memakai validitas lokal tanpa panggilan AI', async () => {
  const text = 'Koki: Pesanannya apa?\nPelanggan: Yang cepat saja.';
  await batchesRoute(new Request('http://localhost/api/batches/1/drafts/1', { method: 'PATCH',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ text, previous: 'Draf semula.' }),
  }), ['1', 'drafts', '1']);
  expect(state.grade).not.toHaveBeenCalled();
  expect(state.save).toHaveBeenCalledWith(1, expect.objectContaining({ text }), { edited: true }, true, 'Draf semula.');
});
