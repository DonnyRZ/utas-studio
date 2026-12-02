import { devices, expect, test, type Page } from '@playwright/test';
import type { Batch, Example, LibraryDetail, StyleLibrary } from '../../src/domain/types';
import { blueprint, capture, jobState, studioState } from './mobile-support';

const readyStyle: StyleLibrary = { id: 7, name: 'Gaya percakapan', exampleCount: 20, versionId: 31, ready: true };
const pendingStyle: StyleLibrary = { id: 8, name: 'Gaya belum ditinjau', exampleCount: 2, versionId: 32, ready: false };
const userPrompt = 'Susahnya jualan online di TikTok';
const { defaultBrowserType: _browserType, ...mobileDevice } = devices['Pixel 5'];

async function state(page: Page, libraries: StyleLibrary[]) {
  await page.route('**/api/state', route => route.fulfill({ json: { ...studioState(), libraries } }));
}

for (const viewport of ['mobile', 'desktop'] as const) test.describe(`gaya referensi ${viewport}`, () => {
  test.use(viewport === 'mobile' ? mobileDevice : { viewport: { width: 1440, height: 900 } });

  test('memilih gaya dari tautan, jumlah tetap mengikuti pilihan, dan hasil menyebut gaya', async ({ page }, testInfo) => {
    await state(page, [readyStyle, pendingStyle]);
    let sent: unknown;
    const done = jobState('generate', { id: 'style-generation', status: 'done', total: 3, completed: 3 });
    const batch: Batch = { id: 1, topic: userPrompt, targetCount: 3, versionId: 31,
      profiles: [readyStyle.name], styleLibraryId: 7, createdAt: new Date().toISOString(), drafts: Array.from({ length: 3 }, (_, i) => ({
        slot: i + 1, text: `Pesanan toko ke-${i + 1} akhirnya masuk.`, profile: readyStyle.name, angle: 'Pesanan', device: '',
      })) };
    await page.route('**/api/styles/7/batches', async route => {
      sent = route.request().postDataJSON();
      await route.fulfill({ json: { ...done, status: 'queued' } });
    });
    await page.route('**/api/jobs/style-generation', route => route.fulfill({ json: done }));
    await page.route('**/api/batches/1', route => route.fulfill({ json: batch }));
    await page.goto('/?style=7');
    const style = page.getByRole('combobox', { name: 'Gaya penulisan' });
    await expect(style).toHaveValue('7');
    await expect(style.getByRole('option', { name: /Gaya belum ditinjau/ })).toBeDisabled();
    await page.getByRole('combobox', { name: 'Jumlah utas' }).selectOption('3');
    await page.getByRole('textbox', { name: 'Topik postingan' }).fill(userPrompt);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await capture(page, testInfo, 'style-composer');
    await page.getByRole('button', { name: 'Buat 3 postingan', exact: true }).click();
    await expect(page.getByRole('heading', { name: '3 draf siap', exact: true })).toBeVisible();
    await expect(page.getByText(`Gaya · ${readyStyle.name}`, { exact: true })).toBeVisible();
    expect(sent).toEqual({ topic: userPrompt, count: 3, libraryId: 7 });
    await expect(page.getByRole('article')).toHaveCount(3);
    await capture(page, testInfo, 'style-results');
  });

  test('tautan buat dengan gaya membuka composer baru sedangkan navigasi biasa mempertahankan hasil', async ({ page }, testInfo) => {
    const otherStyle: StyleLibrary = { id: 9, name: 'Gaya kedua', exampleCount: 2, versionId: 41, ready: true };
    const examples: Example[] = [{ id: 91, revision: 1, text: 'Pesanan datang. Kopinya masih hangat.' },
      { id: 92, revision: 1, text: 'Toko tutup. Pikiran masih menghitung stok.' }];
    await state(page, [readyStyle, otherStyle]);
    await page.route('**/api/styles/9', route => route.fulfill({ json: { library: otherStyle, examples,
      active: { id: 41, blueprint: { ...blueprint, sources: examples } }, analysis: null } satisfies LibraryDetail }));
    const done = jobState('generate', { id: 'navigation-generation', status: 'done', total: 3, completed: 3 });
    const batch: Batch = { id: 1, topic: userPrompt, targetCount: 3, versionId: 31, profiles: [readyStyle.name],
      styleLibraryId: 7, createdAt: new Date().toISOString(), drafts: Array.from({ length: 3 }, (_, index) => ({
        slot: index + 1, text: `Draf tersimpan ke-${index + 1}.`, profile: readyStyle.name, angle: 'Pesanan', device: '',
      })) };
    await page.route('**/api/styles/7/batches', route => route.fulfill({ json: { ...done, status: 'queued' } }));
    await page.route('**/api/jobs/navigation-generation', route => route.fulfill({ json: done }));
    await page.route('**/api/batches/1', route => route.fulfill({ json: batch }));
    await page.goto('/?style=7');
    await page.getByRole('textbox', { name: 'Topik postingan' }).fill(userPrompt);
    await page.getByRole('combobox', { name: 'Jumlah utas' }).selectOption('3');
    await page.getByRole('button', { name: 'Buat 3 postingan', exact: true }).click();
    await expect(page.getByRole('heading', { name: '3 draf siap', exact: true })).toBeVisible();

    const openStyles = () => page.getByRole('link', { name: 'Gaya Penulisan', exact: true }).click();
    const returnToPosts = () => page.getByRole('link', { name: 'Buat Postingan', exact: true }).click();
    const openOtherStyle = async () => {
      await openStyles();
      await page.getByRole('button', { name: /^Gaya kedua/ }).click();
      await expect(page.getByRole('heading', { name: otherStyle.name, exact: true })).toBeVisible();
    };
    await openStyles();
    await returnToPosts();
    await expect(page.getByRole('heading', { name: '3 draf siap', exact: true })).toBeVisible();
    await expect(page.getByText(`Gaya · ${readyStyle.name}`, { exact: true })).toBeVisible();
    await openOtherStyle();
    if (viewport === 'desktop') {
      const popup = page.context().waitForEvent('page');
      await page.getByRole('link', { name: 'Buat postingan dengan gaya ini', exact: true }).click({ modifiers: ['Control'] });
      await (await popup).close();
      await returnToPosts();
      await expect(page.getByRole('heading', { name: '3 draf siap', exact: true })).toBeVisible();
      await expect(page.getByText(`Gaya · ${readyStyle.name}`, { exact: true })).toBeVisible();
      await openOtherStyle();
    }
    await page.getByRole('link', { name: 'Buat postingan dengan gaya ini', exact: true }).click();
    await expect(page.getByRole('textbox', { name: 'Topik postingan' })).toBeVisible();
    await expect(page.getByRole('combobox', { name: 'Gaya penulisan' })).toHaveValue('9');
    await expect(page.getByRole('heading', { name: '3 draf siap', exact: true })).toHaveCount(0);
    await capture(page, testInfo, 'style-return-composer');
  });

  for (const selected of ['8', '999']) test(`tautan gaya ${selected} yang tidak siap tidak diam-diam memakai gaya bebas`, async ({ page }) => {
    await state(page, [readyStyle, pendingStyle]);
    let sent = 0;
    await page.route('**/api/batches', async route => {
      sent++;
      expect(route.request().postDataJSON()).toEqual({ topic: userPrompt, count: 25 });
      await route.fulfill({ status: 503, json: { error: 'Simulasi antrean belum tersedia.' } });
    });
    await page.goto(`/?style=${selected}`);
    const style = page.getByRole('combobox', { name: 'Gaya penulisan' });
    await expect(style).toHaveValue(selected);
    await page.getByRole('textbox', { name: 'Topik postingan' }).fill(userPrompt);
    const notice = page.getByRole('region', { name: 'Mau bahas apa hari ini?' }).getByRole('alert');
    await expect(notice).toContainText(selected === '8' ? 'Blueprint gaya ini belum siap' : 'Gaya dari tautan ini tidak tersedia');
    const submit = page.getByRole('button', { name: 'Buat 25 postingan', exact: true });
    await expect(submit).toBeDisabled();
    expect(sent).toBe(0);
    await style.selectOption('');
    await expect(submit).toBeEnabled();
    await submit.click();
    await expect(notice).toContainText('Simulasi antrean');
    expect(sent).toBe(1);
  });

  test('buat pustaka bernama, simpan dialog utuh, lalu tinjau pemisahan beberapa referensi', async ({ page }, testInfo) => {
    let library: StyleLibrary | null = null;
    const examples: Example[] = [];
    const submitted: string[][] = [];
    const detail = (): LibraryDetail => ({ library: library!, examples, active: null, analysis: null });
    await page.route('**/api/state', route => route.fulfill({ json: { ...studioState(), libraries: library ? [library] : [] } }));
    await page.route('**/api/styles', async route => {
      expect(route.request().postDataJSON()).toEqual({ name: 'Gaya obrolan' });
      library = { id: 19, name: 'Gaya obrolan', exampleCount: 0, versionId: null, ready: false };
      await route.fulfill({ json: detail() });
    });
    await page.route('**/api/styles/19', route => route.fulfill({ json: detail() }));
    await page.route('**/api/styles/19/examples', async route => {
      const { items } = route.request().postDataJSON() as { items: string[] };
      submitted.push(items);
      examples.push(...items.map((text, index) => ({ id: examples.length + index + 1, revision: 1, text })));
      library = { ...library!, exampleCount: examples.length };
      await route.fulfill({ json: { added: items.length, skipped: 0, examples } });
    });
    await page.goto('/gaya');
    await capture(page, testInfo, 'empty-style-library');
    await page.getByRole('button', { name: 'Buat gaya pertama', exact: true }).click();
    const create = page.getByRole('dialog', { name: 'Buat gaya penulisan' });
    await create.getByRole('textbox', { name: 'Nama gaya' }).fill('Gaya obrolan');
    await create.getByRole('button', { name: 'Buat gaya', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Gaya obrolan', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Tambah Contoh', exact: true }).click();
    const add = page.getByRole('dialog', { name: 'Tambah contoh', exact: true });
    const dialogue = 'A : "Paketnya sudah datang?"\n\nB : "Yang datang notifikasi promo."';
    await expect(add.getByRole('combobox', { name: 'Cara menambahkan' })).toHaveValue('single');
    expect(await add.evaluate(element => element.scrollWidth <= element.clientWidth)).toBe(true);
    await add.getByRole('textbox', { name: 'Teks utas referensi' }).fill(dialogue);
    await expect(add.getByText('1 contoh terdeteksi', { exact: true })).toBeVisible();
    await add.getByRole('button', { name: 'Simpan 1 contoh', exact: true }).click();
    await expect(page.getByRole('heading', { name: '1 contoh', exact: true })).toBeVisible();
    expect(submitted[0]).toEqual([dialogue]);
    await page.getByRole('button', { name: 'Tambah Contoh', exact: true }).click();
    await add.getByRole('combobox', { name: 'Cara menambahkan' }).selectOption('multiple');
    const secondReference = 'Referensi kedua.\n\nMasih bagian dari utas yang sama.';
    await add.getByRole('textbox', { name: 'Tempel beberapa utas' }).fill(`${secondReference}\n---\nReferensi ketiga.`);
    await expect(add.getByText('2 contoh terdeteksi', { exact: true })).toBeVisible();
    await add.getByRole('button', { name: 'Simpan 2 contoh', exact: true }).click();
    await expect(page.getByRole('heading', { name: '3 contoh', exact: true })).toBeVisible();
    expect(submitted[1]).toEqual([secondReference, 'Referensi ketiga.']);
    await page.getByRole('button', { name: 'Tambah Contoh', exact: true }).click();
    await add.getByRole('combobox', { name: 'Cara menambahkan' }).selectOption('single');
    const imported = 'Pembeli : "Ada stok?"\n\nPenjual : "Ada harapan."';
    await add.getByLabel('Impor berkas teks').setInputFiles({ name: 'referensi.txt', mimeType: 'text/plain', buffer: Buffer.from(imported) });
    await expect(add.getByRole('textbox', { name: 'Teks utas referensi' })).toHaveValue(imported);
    await add.getByRole('button', { name: 'Simpan 1 contoh', exact: true }).click();
    await expect(page.getByRole('heading', { name: '4 contoh', exact: true })).toBeVisible();
    expect(submitted[2]).toEqual([imported]);
    await capture(page, testInfo, 'named-style-library');
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await expect(page.getByRole('link', { name: 'Buat postingan dengan gaya ini' })).toHaveCount(0);
  });
});

test('penolakan snapshot gaya dari server mempertahankan pilihan dan tidak mencoba ulang sebagai gaya bebas', async ({ page }) => {
  await state(page, [readyStyle]);
  const requests: unknown[] = [];
  await page.route('**/api/styles/7/batches', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ status: 409, json: { error: 'Buat atau perbarui blueprint gaya ini sebelum digunakan.' } });
  });
  await page.goto('/?style=7');
  await page.getByRole('textbox', { name: 'Topik postingan' }).fill(userPrompt);
  await page.getByRole('button', { name: 'Buat 25 postingan', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mau bahas apa hari ini?' }).getByRole('alert')).toContainText('perbarui blueprint');
  await expect(page.getByRole('combobox', { name: 'Gaya penulisan' })).toHaveValue('7');
  expect(requests).toEqual([{ topic: userPrompt, count: 25, libraryId: 7 }]);
});

test('server lama menolak pembuatan bergaya tanpa fallback generik', async ({ page }) => {
  await state(page, [readyStyle]);
  let styledRequests = 0, genericRequests = 0;
  await page.route('**/api/styles/7/batches', route => {
    styledRequests++;
    return route.fulfill({ status: 404, json: { error: 'Halaman tidak ditemukan.' } });
  });
  await page.route('**/api/batches', route => {
    genericRequests++;
    return route.fulfill({ status: 500, json: { error: 'Endpoint generik tidak boleh dipakai.' } });
  });
  await page.goto('/?style=7');
  await page.getByRole('textbox', { name: 'Topik postingan' }).fill(userPrompt);
  await page.getByRole('button', { name: 'Buat 25 postingan', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Mau bahas apa hari ini?' }).getByRole('alert'))
    .toContainText('Gaya atau batch ini belum tersedia');
  expect(styledRequests).toBe(1); expect(genericRequests).toBe(0);
  await expect(page.getByRole('combobox', { name: 'Gaya penulisan' })).toHaveValue('7');
});

test('metadata optimistis bertahan setelah poll server lama dan semua mutasi tetap bergaya', async ({ page }) => {
  await state(page, [readyStyle]);
  const calls: string[] = [];
  let genericMutations = 0;
  const oldBatch: Batch = { id: 1, topic: userPrompt, targetCount: 3, versionId: 31,
    profiles: [readyStyle.name], createdAt: new Date().toISOString(), drafts: [{
      slot: 1, text: 'Pesanan toko akhirnya masuk.', profile: readyStyle.name, angle: 'Pesanan', device: '',
    }] };
  const failed = jobState('generate', { id: 'legacy-poll', status: 'failed', total: 3, completed: 1, error: 'Rilis berubah.' });
  await page.route('**/api/styles/7/batches', route => route.fulfill({ json: { ...failed, status: 'queued' } }));
  await page.route('**/api/jobs/legacy-poll', route => route.fulfill({ json: failed }));
  await page.route('**/api/batches/1', route => route.fulfill({ json: oldBatch }));
  await page.route('**/api/styles/7/batches/1/**', route => {
    calls.push(route.request().url().split('/api/')[1]);
    return route.fulfill({ status: 404, json: { error: 'Halaman tidak ditemukan.' } });
  });
  await page.route('**/api/batches/1/**', route => {
    genericMutations++;
    return route.fulfill({ status: 500, json: { error: 'Mutasi generik tidak boleh dipakai.' } });
  });
  await page.goto('/?style=7');
  await page.getByRole('textbox', { name: 'Topik postingan' }).fill(userPrompt);
  await page.getByRole('combobox', { name: 'Jumlah utas' }).selectOption('3');
  await page.getByRole('button', { name: 'Buat 3 postingan', exact: true }).click();
  await expect(page.getByRole('heading', { name: '1 dari 3 draf siap', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Lengkapi 2 draf', exact: true }).click();
  await expect.poll(() => calls.length).toBe(1);
  const result = page.getByRole('region', { name: '1 dari 3 draf siap' });
  await expect(result.getByRole('alert')).toContainText('Gaya atau batch ini belum tersedia');
  await page.getByRole('article').first().getByRole('button', { name: 'Ganti', exact: true }).click();
  await expect.poll(() => calls.length).toBe(2);
  await page.getByRole('article').first().getByRole('button', { name: 'Edit', exact: true }).click();
  const edit = page.getByRole('dialog', { name: 'Edit draf', exact: true });
  await edit.getByRole('textbox', { name: 'Isi postingan' }).fill('Draf yang diubah pengguna.');
  await edit.getByRole('button', { name: 'Simpan', exact: true }).click();
  await expect.poll(() => calls.length).toBe(3);
  await expect(edit.getByRole('alert')).toContainText('Gaya atau batch ini belum tersedia');
  expect(calls).toEqual(['styles/7/batches/1/complete', 'styles/7/batches/1/drafts/1/replace', 'styles/7/batches/1/drafts/1']);
  expect(genericMutations).toBe(0);
});
