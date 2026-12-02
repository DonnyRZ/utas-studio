import { devices, expect, test } from '@playwright/test';
import { DEMO_TOPIC } from '../../src/domain/demo';
import { batchState, capture, checkSheet, jobState, studioState, topic } from './mobile-support';

test.use({ ...devices['Pixel 5'] });

test('jumlah utas mobile dapat dipilih dan target hasil mengikuti pilihan', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  const batch = { ...batchState(3), targetCount: 3 };
  await page.route('**/api/state', route => route.fulfill({ json: studioState() }));
  await page.route('**/api/batches', route => {
    expect(route.request().postDataJSON()).toEqual({ topic, count: 3 });
    return route.fulfill({ json: jobState('generate', { total: 3, completed: 0 }) });
  });
  await page.route('**/api/jobs/generate', route => route.fulfill({ json: jobState('generate', { status: 'done', total: 3, completed: 3 }) }));
  await page.route('**/api/batches/1', route => route.fulfill({ json: batch }));
  await page.goto('/');
  const quantity = page.getByRole('combobox', { name: 'Jumlah utas' });
  await expect(quantity.locator('option')).toHaveCount(25);
  await expect(page.getByText('Maksimal 25 sekali buat')).toHaveCount(0);
  const [badge, select] = await Promise.all([
    page.getByRole('combobox', { name: 'Gaya penulisan' }).boundingBox(),
    quantity.boundingBox(),
  ]);
  expect(badge && select && badge.x + badge.width < select.x).toBe(true);
  expect(badge && select && Math.abs(badge.y + badge.height / 2 - select.y - select.height / 2)).toBeLessThan(2);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await quantity.selectOption('3');
  await page.getByRole('textbox', { name: 'Topik postingan' }).fill(topic);
  await page.getByRole('button', { name: 'Buat 3 postingan' }).tap();
  await expect(page.getByRole('heading', { name: '3 draf siap', exact: true })).toBeVisible();
  await expect(page.getByRole('article')).toHaveCount(3);
  await expect(page.getByRole('button', { name: /^Lengkapi/ })).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test('composer mobile, navigasi saat mengetik, dan riwayat kosong', async ({ page }, testInfo) => {
  await page.route('**/api/state', route => route.fulfill({ json: studioState() }));
  await page.goto('/');
  const nav = page.getByRole('navigation');
  await expect(nav).toHaveCSS('position', 'fixed');
  await expect(nav.getByRole('link', { name: 'Buat Postingan' })).toHaveAttribute('aria-current', 'page');
  const generate = page.getByRole('button', { name: 'Buat 25 postingan' });
  await expect(generate).toBeDisabled();
  await capture(page, testInfo, '01-composer');
  const input = page.getByRole('textbox', { name: 'Topik postingan' });
  await input.tap();
  await input.fill(topic);
  await expect(nav).toBeHidden();
  await expect(generate).toBeEnabled();
  await page.getByRole('heading').tap();
  await expect(nav).toBeVisible();
  await page.getByRole('button', { name: 'Riwayat' }).tap();
  const history = page.getByRole('dialog', { name: 'Riwayat' });
  await checkSheet(page, history);
  await expect(history.getByText('Belum ada riwayat draf.')).toBeVisible();
  await history.getByRole('button', { name: 'Tutup panel' }).tap();
  await expect(history).toHaveCount(0);
  await expect(input).toHaveValue(topic);
});

test('mode demo memberi jalan kembali ke topik contoh', async ({ page }) => {
  await page.route('**/api/state', route => route.fulfill({ json: { ...studioState(), mode: 'demo' } }));
  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Topik postingan' });
  await input.fill('One Piece mau tamat');
  await page.getByRole('button', { name: 'Lihat 25 contoh' }).tap();
  await expect(page.getByRole('region', { name: 'Mau bahas apa hari ini?' }).getByRole('alert')).toContainText('Gunakan mode live');
  await expect(input).toHaveValue('One Piece mau tamat');
  await page.getByRole('button', { name: 'Pakai topik demo' }).tap();
  await expect(input).toHaveValue(DEMO_TOPIC);
  await expect(page.getByRole('region', { name: 'Mau bahas apa hari ini?' }).getByRole('alert')).toHaveCount(0);
});

test('progres, draf tersimpan, edit, konfirmasi, salin, pengganti, dan riwayat', async ({ page, context }, testInfo) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  let batch = batchState(25);
  let complete = false;
  let job = jobState('generate');
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  await page.route('**/api/state', route => route.fulfill({ json: { ...studioState(), history: [
    { id: 1, topic, count: 25, createdAt: today.toISOString() },
    { id: 2, topic: 'Koki', count: 25, createdAt: yesterday.toISOString() },
  ] } }));
  await page.route('**/api/batches', route => route.fulfill({ json: job }));
  await page.route('**/api/jobs/*', route => route.fulfill({ json: {
    ...job, status: complete ? 'done' : 'working',
  } }));
  await page.route('**/api/batches/1', route => route.fulfill({ json: batch }));
  await page.route('**/api/batches/1/drafts/1', async route => {
    batch.drafts[0].text = route.request().postDataJSON().text;
    await route.fulfill({ json: batch });
  });
  await page.route('**/api/batches/1/drafts/1/replace', route => {
    job = jobState('replace', { phase: 'Mencari alternatif', completed: 0, total: null });
    complete = false;
    return route.fulfill({ json: job });
  });

  await page.goto('/');
  await page.getByRole('textbox', { name: 'Topik postingan' }).fill(topic);
  await page.getByRole('button', { name: 'Buat 25 postingan' }).tap();
  await expect(page.getByRole('heading', { name: 'Sedang membuat draf' })).toBeVisible();
  await expect(page.getByRole('progressbar')).toHaveAttribute('value', '12');
  await expect(page.getByText('12 dari 25 draf lolos')).toBeVisible();
  complete = true;
  await expect(page.getByRole('article')).toHaveCount(25);
  await capture(page, testInfo, '05-hasil');
  const first = page.getByRole('article').first();
  const edit = page.getByRole('dialog', { name: 'Edit draf' });
  await first.getByRole('button', { name: 'Edit' }).tap();
  await checkSheet(page, edit);
  await capture(page, testInfo, '06-edit-draf');
  const editor = edit.getByRole('textbox', { name: 'Isi postingan' });
  await editor.fill('Wawancara selesai. Ide jawaban terbaik muncul di lift.');
  await edit.getByRole('button', { name: 'Tutup', exact: true }).tap();
  const confirm = page.getByRole('dialog', { name: 'Buang perubahan?' });
  await expect(confirm).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(2);
  await confirm.getByRole('button', { name: 'Lanjut edit' }).tap();
  await expect(editor).toHaveValue('Wawancara selesai. Ide jawaban terbaik muncul di lift.');
  await edit.getByRole('button', { name: 'Simpan' }).tap();
  await expect(first).toContainText('Ide jawaban terbaik muncul di lift.');
  await first.getByRole('button', { name: 'Salin' }).tap();
  await expect(page.getByText('Draf disalin.')).toBeVisible();

  await page.evaluate(() => {
    Object.defineProperty(navigator.clipboard, 'writeText', {
      value: () => Promise.reject(new Error('clipboard denied')),
    });
  });
  await first.getByRole('button', { name: 'Salin' }).tap();
  const copyPanel = page.getByRole('dialog', { name: 'Salin draf' });
  await checkSheet(page, copyPanel);
  const selection = copyPanel.getByRole('textbox');
  expect(await selection.evaluate((node: HTMLTextAreaElement) => [node.selectionStart, node.selectionEnd]))
    .toEqual([0, batch.drafts[0].text.length]);
  await copyPanel.getByRole('button', { name: 'Tutup panel' }).tap();

  await first.getByRole('button', { name: 'Ganti' }).tap();
  await expect(first.getByRole('button', { name: 'Mencari alternatif…' })).toBeVisible();
  await expect(first).toContainText('Ide jawaban terbaik muncul di lift.');
  await expect(page.getByRole('article').nth(1).getByRole('button', { name: 'Salin' })).toBeVisible();
  batch.drafts[0].text = 'Tiga hari menunggu balasan perekrut. Ternyata masuk folder spam.';
  complete = true;
  await expect(first).toContainText('Ternyata masuk folder spam.');
  await page.getByRole('button', { name: 'Riwayat' }).tap();
  const history = page.getByRole('dialog', { name: 'Riwayat' });
  await checkSheet(page, history);
  await expect(history.getByRole('heading', { name: 'Hari ini' })).toBeVisible();
  await expect(history.getByRole('heading', { name: 'Kemarin' })).toBeVisible();
  await history.getByRole('button', { name: new RegExp(topic) }).tap();
  await expect(history).toHaveCount(0);
  await expect(page.getByRole('article')).toHaveCount(25);
});

for (const count of [18, 0]) {
  test(`hasil ${count} draf mempertahankan topik dan bisa dilengkapi`, async ({ page }) => {
    const batch = { ...batchState(count), lastError: 'Pembuatan draf belum berhasil.' };
    const pending = jobState('generate', { completed: count });
    await page.route('**/api/state', route => route.fulfill({ json: {
      ...studioState(), history: [{ ...batch, count }],
    } }));
    await page.route('**/api/batches/1', route => route.fulfill({ json: batch }));
    await page.route('**/api/batches/1/complete', route => route.fulfill({ json: pending }));
    await page.route('**/api/jobs/generate', route => route.fulfill({ json: pending }));
    await page.goto('/');
    await page.getByRole('button', { name: 'Riwayat' }).tap();
    await page.getByRole('dialog').getByRole('button', { name: new RegExp(topic) }).tap();
    await expect(page.getByRole('heading', { name: count ? '18 dari 25 draf siap' : 'Draf belum siap' })).toBeVisible();
    await expect(page.getByRole('article')).toHaveCount(count);
    await expect(page.getByText(`Topik · ${topic}`)).toBeVisible();
    await page.getByRole('button', { name: count ? 'Lengkapi 7 draf' : 'Coba lagi' }).tap();
    await expect(page.getByRole('progressbar')).toHaveAttribute('value', String(count));
  });
}
