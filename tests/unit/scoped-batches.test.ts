import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ enqueue: vi.fn(), saveDraft: vi.fn(), getBatch: vi.fn(), readBatch: vi.fn(), snapshotStyle: vi.fn() }));
vi.mock('../../src/server/config', () => ({ mode: 'live' }));
vi.mock('../../src/server/db/jobs', () => ({ enqueue: state.enqueue }));
vi.mock('../../src/server/db/style-libraries', () => ({ snapshotStyle: state.snapshotStyle }));
vi.mock('../../src/server/db/batches', () => ({
  getBatch: state.getBatch, readBatch: state.readBatch, saveDraft: state.saveDraft,
}));
import { batchesRoute } from '../../src/server/http/batches';

const styleContext = { libraryId: 7, name: 'Gaya A', version: { id: 31, blueprint: {
  profiles: [], sources: [{ id: 10, revision: 1, text: 'Sumber versi yang dipilih.' }], sourceCount: 1, checks: [],
} } };
const originalDraft = { slot: 1, text: 'Teks semula.', profile: 'Gaya A', angle: 'Ide', device: '' };
const request = (value?: object, method = 'POST') => new Request('http://localhost/api/styles/7/batches', {
  method, headers: { 'Content-Type': 'application/json' }, body: method === 'GET' ? undefined : JSON.stringify(value ?? {}),
});

beforeEach(() => {
  for (const fn of Object.values(state)) fn.mockReset();
  state.snapshotStyle.mockResolvedValue(styleContext);
  state.getBatch.mockResolvedValue({ id: 1, topic: 'koki', drafts: [originalDraft], styleContext });
  state.readBatch.mockResolvedValue({ id: 1, styleLibraryId: 7, drafts: [originalDraft] });
  state.enqueue.mockResolvedValue({ id: 'queued' });
});

it.each([undefined, 7])('namespace memaksa gaya 7 ketika payload libraryId=%s', async libraryId => {
  await batchesRoute(request({ topic: 'koki', count: 3, libraryId }), [], 7);
  expect(state.snapshotStyle).toHaveBeenCalledWith(7);
  expect(state.enqueue).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({
    topic: 'koki', count: 3, version: styleContext.version, profiles: ['Gaya A'], styleContext,
  }) }));
});

it('menolak libraryId payload yang berbeda dari namespace sebelum membuat batch', async () => {
  await expect(batchesRoute(request({ topic: 'koki', libraryId: 8 }), [], 7)).rejects.toMatchObject({ status: 400 });
  expect(state.enqueue).not.toHaveBeenCalled();
  expect(state.snapshotStyle).not.toHaveBeenCalled();
});

it('API generik tetap menerima permintaan gaya eksplisit yang sudah didukung server baru', async () => {
  await batchesRoute(request({ topic: 'koki', libraryId: 7 }), []);
  expect(state.snapshotStyle).toHaveBeenCalledWith(7);
  expect(state.enqueue).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ styleContext }) }));
});

it('API generik tetap membuat batch bebas tanpa mencari gaya', async () => {
  await batchesRoute(request({ topic: 'koki', count: 1 }), []);
  expect(state.snapshotStyle).not.toHaveBeenCalled();
  expect(state.enqueue).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({
    count: 1, profiles: ['Kreatif bebas'], version: expect.objectContaining({ id: 0 }),
  }) }));
});

for (const sourceLibrary of [8, null]) {
  for (const [parts, method, value] of [
    [['1', 'complete'], 'POST', {}],
    [['1', 'drafts', '1', 'replace'], 'POST', {}],
    [['1', 'drafts', '1'], 'PATCH', { text: 'Utas yang diedit.', previous: originalDraft.text }],
    [['1'], 'GET', undefined],
  ] as const) {
    it(`menolak ${method} ${parts.join('/')} bila batch berasal dari gaya ${sourceLibrary}`, async () => {
      state.getBatch.mockResolvedValue({ id: 1, topic: 'koki', drafts: [originalDraft],
        styleContext: sourceLibrary === null ? null : { ...styleContext, libraryId: sourceLibrary } });
      await expect(batchesRoute(request(value, method), [...parts], 7)).rejects.toMatchObject({ status: 404 });
      expect(state.enqueue).not.toHaveBeenCalled();
      expect(state.saveDraft).not.toHaveBeenCalled();
      expect(state.readBatch).not.toHaveBeenCalled();
    });
  }
}

it('scope yang cocok dapat melengkapi batch dan mengganti satu slot tanpa memilih versi gaya baru', async () => {
  await batchesRoute(request(), ['1', 'complete'], 7);
  await batchesRoute(request(), ['1', 'drafts', '1', 'replace'], 7);
  expect(state.enqueue).toHaveBeenNthCalledWith(1, expect.objectContaining({ kind: 'generate', batchId: 1 }));
  expect(state.enqueue).toHaveBeenNthCalledWith(2, expect.objectContaining({ kind: 'replace', batchId: 1, slot: 1,
    input: expect.objectContaining({ previousText: originalDraft.text }) }));
  expect(state.snapshotStyle).not.toHaveBeenCalled();
});

it('edit pada scope yang cocok tetap mengembalikan metadata library publik', async () => {
  const edited = 'Utas yang diedit.';
  const result = await batchesRoute(request({ text: edited, previous: originalDraft.text }, 'PATCH'), ['1', 'drafts', '1'], 7);
  expect(state.saveDraft).toHaveBeenCalledWith(1, { ...originalDraft, text: edited }, { edited: true }, true, originalDraft.text);
  expect(result).toMatchObject({ id: 1, styleLibraryId: 7 });
  expect(state.snapshotStyle).not.toHaveBeenCalled();
});

it('GET generik tetap bisa membaca batch tanpa namespace', async () => {
  await expect(batchesRoute(request(undefined, 'GET'), ['1'])).resolves.toMatchObject({ id: 1 });
  expect(state.readBatch).toHaveBeenCalledWith(1);
});
