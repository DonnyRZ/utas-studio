import { devices, expect, test, type Page } from '@playwright/test';
import type { Example, Job, Version } from '../../src/domain/types';
import { blueprint, capture, checkSheet, jobState, studioState } from './mobile-support';

test.use({ ...devices['Pixel 5'] });

async function namedLibrary(page: Page, get: () => { examples: Example[]; active: Version | null; analysis: Job | null }) {
  const detail = () => {
    const value = get();
    return { ...value, library: { id: 1, name: 'Gaya obrolan', exampleCount: value.examples.length,
      versionId: value.active?.id ?? null, ready: !!value.active?.blueprint.sources?.length } };
  };
  await page.route('**/api/state', route => route.fulfill({ json: {
    ...studioState(), libraries: [detail().library],
    running: get().analysis?.status === 'working' ? get().analysis : null,
  } }));
  await page.route('**/api/styles/1', route => route.fulfill({ json: detail() }));
}

async function openLibrary(page: Page) {
  await page.goto('/gaya');
  await page.getByRole('button', { name: /^Gaya obrolan/ }).tap();
  await expect(page.getByRole('heading', { name: 'Gaya obrolan', exact: true })).toBeVisible();
}

test('pustaka, panel impor, edit contoh, dan konfirmasi hapus', async ({ page }, testInfo) => {
  let examples: Example[] = [];
  const pasted = 'Katanya cuma cek stok. Tahu-tahu sudah tutup toko.\n\nMau catat pengeluaran. Sekarang beli buku catatan.';
  await namedLibrary(page, () => ({ examples, active: null, analysis: null }));
  await page.route('**/api/styles/1/examples', route => {
    examples = route.request().postDataJSON().items.map((text: string, index: number) => ({ id: index + 1, revision: 1, text }));
    return route.fulfill({ json: { added: 2, skipped: 0 } });
  });
  await page.route('**/api/styles/1/examples/1', route => {
    if (route.request().method() === 'PATCH') examples[0] = { id: 1, revision: 2, text: route.request().postDataJSON().text };
    else examples = examples.filter(({ id }) => id !== 1);
    return route.fulfill({ json: { examples } });
  });
  await openLibrary(page);
  await expect(page.getByRole('link', { name: 'Gaya Penulisan' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Belum ada contoh')).toBeVisible();
  await expect(page.getByText('Blueprint belum dibuat')).toBeVisible();
  await capture(page, testInfo, '12-gaya-kosong');
  const add = page.getByRole('button', { name: 'Tambah Contoh' });
  await add.tap();
  const paste = page.getByRole('dialog', { name: 'Tambah contoh' });
  await paste.getByRole('combobox', { name: 'Cara menambahkan' }).selectOption('multiple');
  const input = paste.getByRole('textbox', { name: 'Tempel beberapa utas' });
  await checkSheet(page, paste);
  await input.fill(pasted);
  await expect(paste.getByText('2 contoh terdeteksi')).toBeVisible();
  await capture(page, testInfo, '13-tempel-contoh');
  await paste.getByRole('button', { name: 'Tutup panel' }).tap();
  await add.tap();
  await expect(input).toHaveValue(pasted);
  await paste.getByRole('button', { name: 'Simpan 2 contoh' }).tap();
  const library = page.getByRole('region', { name: 'Pustaka contoh' });
  await expect(library.getByRole('article')).toHaveCount(2);
  const first = library.getByRole('article').first();
  await first.getByRole('button', { name: 'Edit' }).tap();
  const edit = page.getByRole('dialog', { name: 'Edit contoh' });
  await checkSheet(page, edit);
  await edit.getByRole('textbox').fill('Buka toko jam tujuh, habis stok jam delapan.');
  await edit.getByRole('button', { name: 'Simpan' }).tap();
  await expect(first).toContainText('habis stok jam delapan');
  await first.getByRole('button', { name: 'Hapus' }).tap();
  const remove = page.getByRole('dialog', { name: 'Hapus contoh ini?' });
  await expect(remove).toBeVisible();
  await remove.getByRole('button', { name: 'Batal' }).tap();
  await expect(library.getByRole('article')).toHaveCount(2);
  await first.getByRole('button', { name: 'Hapus' }).tap();
  await remove.getByRole('button', { name: 'Hapus' }).tap();
  await expect(library.getByRole('article')).toHaveCount(1);
});

test('progres dan kegagalan analisis, pratinjau, edit, aktivasi, dan versi baru', async ({ page }, testInfo) => {
  const examples = [
    { id: 1, revision: 1, text: 'Katanya cuma cek stok.' },
    { id: 2, revision: 1, text: 'Tahu-tahu toko tutup.' },
  ];
  let job: Job | null = null;
  let active: Version | null = null;
  await namedLibrary(page, () => ({ examples, active, analysis: job?.status === 'working' ? null : job }));
  await page.route('**/api/styles/1/analyze', route => {
    job = jobState('analyze', { libraryId: 1, total: 2, completed: 1, phase: 'Membaca contoh utas' });
    return route.fulfill({ json: job });
  });
  await page.route('**/api/jobs/analyze', route => route.fulfill({ json: job }));
  await page.route('**/api/styles/1/blueprint', route => {
    expect(route.request().postDataJSON().profiles[0].name).toBe(active ? 'Humor observasi' : 'Humor keseharian');
    active = { id: (active?.id ?? 0) + 1, blueprint: { ...blueprint, sources: examples } };
    job = null;
    return route.fulfill({ json: active });
  });
  await openLibrary(page);
  await page.getByRole('button', { name: 'Buat Blueprint' }).tap();
  await expect(page.getByRole('heading', { name: 'Menganalisis contoh' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '1');
  job = { ...jobState('analyze', { libraryId: 1 }), status: 'failed', error: 'Analisis terputus.' };
  await expect(page.getByRole('heading', { name: 'Analisis belum berhasil' })).toBeVisible();
  await expect(page.getByText('2 contoh tetap tersimpan.')).toBeVisible();
  await page.getByRole('button', { name: 'Coba lagi' }).tap();
  await expect(page.getByRole('heading', { name: 'Menganalisis contoh' })).toBeVisible();
  job = { ...jobState('analyze', { libraryId: 1 }), status: 'done', result: { ...blueprint, sources: examples } };
  await page.getByRole('button', { name: 'Buka pratinjau' }).tap();
  const preview = page.getByRole('dialog', { name: 'Pratinjau blueprint' });
  await checkSheet(page, preview);
  await expect(preview.getByText('Mulai dari detail yang dikenal pembaca.')).toBeVisible();
  await capture(page, testInfo, '18-pratinjau-blueprint');
  await preview.getByRole('button', { name: 'Edit dan simpan' }).tap();
  const edit = page.getByRole('dialog', { name: 'Edit dan simpan gaya' });
  await checkSheet(page, edit);
  await edit.getByRole('textbox', { name: 'Nama gaya' }).fill('Humor keseharian');
  await edit.getByRole('button', { name: 'Simpan Gaya' }).tap();
  await expect(page.getByText('Versi 1 · Aktif')).toBeVisible();
  await expect(page.getByRole('link', { name: 'Buat postingan dengan gaya ini' })).toHaveAttribute('href', '/?style=1');
  await page.getByRole('button', { name: 'Perbarui Blueprint' }).tap();
  await expect(page.getByRole('heading', { name: 'Menganalisis contoh' })).toBeVisible();
  job = { ...jobState('analyze', { libraryId: 1 }), status: 'done', result: { ...blueprint, sources: examples } };
  await page.getByRole('button', { name: 'Buka pratinjau' }).tap();
  await expect(preview.getByText('Versi 1 tetap aktif sampai versi baru disimpan.')).toBeVisible();
  await preview.getByRole('button', { name: 'Edit dan simpan' }).tap();
  await edit.getByRole('button', { name: 'Simpan versi baru' }).tap();
  await expect(page.getByText('Versi 2 · Aktif')).toBeVisible();
});

test('layout, tombol, dan tab muat pada viewport sempit', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.route('**/api/state', route => route.fulfill({ json: { ...studioState(), libraries: [] } }));
  await page.goto('/');
  await expect(page.getByRole('textbox', { name: 'Topik postingan' })).toBeVisible();
  const tab = page.getByRole('link', { name: 'Gaya Penulisan' });
  expect((await tab.boundingBox())?.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await tab.tap();
  await expect(page.getByRole('heading', { name: 'Gaya Penulisan' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});
