import { beforeEach, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ enqueue: vi.fn(), saveDraft: vi.fn(), gradeRelevance: vi.fn(), reviewColons: vi.fn(), originalText: 'Teks semula.' }));
vi.mock('../../src/server/config', () => ({ mode: 'live' }));
vi.mock('../../src/server/db/jobs', () => ({ enqueue: state.enqueue }));
vi.mock('../../src/server/db/style-libraries', () => ({ snapshotStyle: vi.fn() }));
vi.mock('../../src/server/ai/content-check', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/server/ai/content-check')>(), gradeRelevance: state.gradeRelevance,
}));
vi.mock('../../src/server/ai/colon-check', async importOriginal => ({
  ...await importOriginal<typeof import('../../src/server/ai/colon-check')>(), reviewColons: state.reviewColons,
}));
vi.mock('../../src/server/db/batches', () => ({
  getBatch: async () => ({ topic: 'koki', drafts: [{ slot: 1, text: state.originalText, profile: 'Kreatif bebas', angle: '', device: '' }] }),
  readBatch: async () => ({}), saveDraft: state.saveDraft,
}));
import { batchesRoute } from '../../src/server/http/batches';
import { colonOccurrences } from '../../src/server/ai/colon-check';
import { Problem } from '../../src/server/errors';

const request = (value: object, method = 'POST') => new Request('http://localhost/api/batches', {
  method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(value),
});
beforeEach(() => {
  state.enqueue.mockReset(); state.saveDraft.mockReset(); state.originalText = 'Teks semula.';
  state.gradeRelevance.mockReset().mockResolvedValue(new Map([[1, {
    slot: 1, relevant: false, evidence: '', reason: 'Relevansi bukan syarat edit manual.',
  }]]));
  state.reviewColons.mockReset().mockImplementation(async (drafts: { slot: number; text: string }[]) => new Map(drafts.map(({slot,text}) => [slot, {
    slot, valid: true, proofValid: true, reason: '', returnedSlots: [slot],
    colons: colonOccurrences(text).map(item => ({ ...item, kind: 'dialogue' as const, reason: 'Penutur menyampaikan ucapan.' })),
  }])));
});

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
it.each([';', '—'])('menolak tanda baca %s pada edit draf', async punctuation => {
  await expect(batchesRoute(request({ text: 'Teks'+punctuation, previous: 'Teks semula.' }, 'PATCH'),
    ['1', 'drafts', '1'])).rejects.toMatchObject({ status: 400 });
  expect(state.saveDraft).not.toHaveBeenCalled();
  expect(state.gradeRelevance).not.toHaveBeenCalled();
  expect(state.reviewColons).not.toHaveBeenCalled();
});

it('menyimpan edit dialog dengan titik dua yang memenuhi pengecualian', async () => {
  const text = 'Rani: "Sudah selesai?"\nDara: "Belum."';
  await batchesRoute(request({ text, previous: 'Teks semula.' }, 'PATCH'), ['1', 'drafts', '1']);
  expect(state.saveDraft).toHaveBeenCalledWith(1, expect.objectContaining({ slot: 1, text }),
    expect.objectContaining({ edited: true, colon: expect.objectContaining({ proofValid: true }) }), true, 'Teks semula.');
});

it('menerima dialog Koki/Pelanggan tanpa petikan berdasarkan makna, bukan rubrik relevansi atau gaya', async () => {
  const text = 'Koki: Pesanannya apa?\nPelanggan: Yang paling cepat saja.';
  await batchesRoute(request({ text, previous: 'Teks semula.' }, 'PATCH'), ['1', 'drafts', '1']);
  expect(state.gradeRelevance).not.toHaveBeenCalled();
  expect(state.reviewColons).toHaveBeenCalledTimes(1);
  expect(state.reviewColons).toHaveBeenCalledWith([{ slot: 1, text }]);
  expect(state.saveDraft).toHaveBeenCalledWith(1, expect.objectContaining({ text }),
    expect.objectContaining({ edited: true, colon: expect.objectContaining({ proofValid: true }) }), true, 'Teks semula.');
});

it.each([
  { text: 'Gerbang dibuka pukul 06:25.', kinds: ['time'] as const },
  { text: 'Petugas: Silakan datang pukul 06:25.', kinds: ['dialogue', 'time'] as const },
])('menyimpan edit waktu atau campuran dialog dengan bukti tiap jenis yang diizinkan $text', async ({text,kinds}) => {
  state.reviewColons.mockResolvedValue(new Map([[1, {slot:1,valid:true,proofValid:true,reason:'',returnedSlots:[1],
    colons:colonOccurrences(text).map((item,index)=>({...item,kind:kinds[index],reason:'Fungsi titik dua diizinkan.'})),
  }]]));
  await batchesRoute(request({ text, previous: state.originalText }, 'PATCH'), ['1','drafts','1']);
  expect(state.reviewColons).toHaveBeenCalledWith([{slot:1,text}]);
  expect(state.gradeRelevance).not.toHaveBeenCalled();
  expect(state.saveDraft).toHaveBeenCalledWith(1,expect.objectContaining({text}),
    expect.objectContaining({colon:expect.objectContaining({valid:true,proofValid:true})}),true,'Teks semula.');
  expect(state.saveDraft.mock.calls[0][2].colon.colons.map((item:{kind:string})=>item.kind)).toEqual(kinds);
});

it.each(['Catatan dapur: Pesanan menumpuk.', 'Alamatnya https://contoh.test', 'Perbandingan bahan 2:1.', 'Teks:'])(
  'menolak titik dua selain dialog atau waktu tanpa mengubah draf pada %s', async text => {
    state.reviewColons.mockResolvedValue(new Map([[1, { slot: 1, valid: false, proofValid: true,
      reason: 'Titik dua dipakai untuk judul, URL, atau rasio, bukan dialog atau waktu.', returnedSlots: [1],
      colons: colonOccurrences(text).map(item => ({ ...item, kind: 'other' as const, reason: 'Bukan dialog.' })) }]]));
    await expect(batchesRoute(request({ text, previous: state.originalText }, 'PATCH'), ['1', 'drafts', '1']))
      .rejects.toMatchObject({ status: 400, message: expect.stringContaining('bukan dialog') });
    expect(state.reviewColons).toHaveBeenCalledTimes(1);
    expect(state.gradeRelevance).not.toHaveBeenCalled();
    expect(state.saveDraft).not.toHaveBeenCalled();
    expect(state.originalText).toBe('Teks semula.');
  });

it('gagal tertutup bila penilaian titik dua tidak kembali', async () => {
  state.reviewColons.mockResolvedValue(new Map());
  await expect(batchesRoute(request({ text: 'Koki: Sudah siap.\nPelanggan: Terima kasih.', previous: state.originalText }, 'PATCH'),
    ['1', 'drafts', '1'])).rejects.toMatchObject({ status: 400, message: expect.stringContaining('dialog') });
  expect(state.saveDraft).not.toHaveBeenCalled();
});

it('edit tanpa titik dua tidak memanggil penilai', async () => {
  await batchesRoute(request({ text: 'Tulisan bebas dari pengguna.', previous: state.originalText }, 'PATCH'), ['1', 'drafts', '1']);
  expect(state.gradeRelevance).not.toHaveBeenCalled();
  expect(state.reviewColons).not.toHaveBeenCalled();
  expect(state.saveDraft).toHaveBeenCalledTimes(1);
});

it('edit tanpa perubahan tidak memanggil penilai meskipun mengandung titik dua', async () => {
  state.originalText = 'Koki: Sudah siap.\nPelanggan: Terima kasih.';
  await batchesRoute(request({ text: state.originalText, previous: state.originalText }, 'PATCH'), ['1', 'drafts', '1']);
  expect(state.gradeRelevance).not.toHaveBeenCalled();
  expect(state.reviewColons).not.toHaveBeenCalled();
  expect(state.saveDraft).not.toHaveBeenCalled();
});

it('edit kedaluwarsa ditolak sebelum penilaian berbayar dan penyimpanan', async () => {
  await expect(batchesRoute(request({ text: 'Koki: Sudah siap.\nPelanggan: Terima kasih.', previous: 'Versi lama.' }, 'PATCH'),
    ['1', 'drafts', '1'])).rejects.toMatchObject({ status: 409 });
  expect(state.gradeRelevance).not.toHaveBeenCalled();
  expect(state.reviewColons).not.toHaveBeenCalled();
  expect(state.saveDraft).not.toHaveBeenCalled();
});

it('kegagalan provider menolak edit sebelum penyimpanan', async () => {
  state.reviewColons.mockRejectedValue(new Problem(502, 'Penilai belum merespons.'));
  await expect(batchesRoute(request({ text: 'Aku: Sudah siap.', previous: state.originalText }, 'PATCH'),
    ['1', 'drafts', '1'])).rejects.toMatchObject({ status: 502 });
  expect(state.saveDraft).not.toHaveBeenCalled();
});

it('CAS masih menolak perubahan bersamaan yang terjadi selama pemeriksaan kolon', async () => {
  const text = 'Aku: Sudah siap.';
  const good = await state.reviewColons([{ slot: 1, text }]);
  state.reviewColons.mockClear();
  let release!: () => void;
  const held = new Promise<void>(resolve => { release = resolve; });
  state.reviewColons.mockImplementation(async () => { await held; return good; });
  state.saveDraft.mockImplementation(async (...args) => {
    expect(args[4]).toBe('Teks semula.');
    throw new Problem(409, 'Draf berubah selama penilaian.');
  });
  const pending = batchesRoute(request({ text, previous: 'Teks semula.' }, 'PATCH'), ['1', 'drafts', '1']);
  await vi.waitFor(() => expect(state.reviewColons).toHaveBeenCalledTimes(1));
  expect(state.saveDraft).not.toHaveBeenCalled();
  state.originalText = 'Teks dari penulis lain.';
  const rejected = expect(pending).rejects.toMatchObject({ status: 409 });
  release(); await rejected;
  expect(state.originalText).toBe('Teks dari penulis lain.');
});
