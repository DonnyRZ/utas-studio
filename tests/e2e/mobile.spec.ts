import { devices, expect, test } from '@playwright/test';
import { DEMO_TOPIC } from '../../src/domain/demo';
import { freeWritingVersion } from '../../src/domain/free-writing';

test.use({ ...devices['Pixel 5'] });

async function state(page: import('@playwright/test').Page, mode: 'demo' | 'live') {
  await page.route('**/api/state', route => route.fulfill({ json: {
    mode, examples: [], active: null, styles: freeWritingVersion,
    history: [], running: null, analysis: null,
  } }));
}

test('instalasi mobile memiliki manifest standalone dan ikon PNG yang valid', async ({ page, request }) => {
  await state(page, 'demo');
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const response = await request.get(href!);
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest.display).toBe('standalone');
  expect(manifest.id).toBe('/');
  expect(manifest.start_url).toBe('/');
  expect(manifest.scope).toBe('/');
  for (const size of [192, 512]) {
    const icon = manifest.icons.find((item: { sizes: string; purpose: string }) =>
      item.sizes === `${size}x${size}` && item.purpose === 'any');
    expect(icon).toBeTruthy();
  }
  expect(manifest.icons.some((item: { purpose: string }) => item.purpose === 'maskable')).toBe(true);
  for (const icon of manifest.icons) {
    const file = await request.get(icon.src);
    expect(file.ok()).toBe(true);
    expect(file.headers()['content-type']).toContain('image/png');
    const data = await file.body();
    expect(data.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
    expect(`${data.readUInt32BE(16)}x${data.readUInt32BE(20)}`).toBe(icon.sizes);
  }
  await expect(page.locator('meta[name="mobile-web-app-capable"]')).toHaveAttribute('content', 'yes');
  await expect(page.locator('meta[name="apple-mobile-web-app-title"]')).toHaveAttribute('content', 'Utas Studio');
  const apple = await page.locator('link[rel="apple-touch-icon"]').getAttribute('href');
  expect((await request.get(apple!)).ok()).toBe(true);
  await page.getByRole('link', { name: 'Gaya Penulisan' }).click();
  await expect(page).toHaveURL(/\/gaya$/);
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', href!);
});

for (const mode of ['demo', 'live'] as const) {
  test(`ketuk topik pada mobile ${mode} menerima ketikan dan mempertahankan input`, async ({ page }) => {
    await state(page, mode);
    let sent = 0;
    await page.route('**/api/batches', async route => {
      sent++;
      expect(route.request().postDataJSON()).toEqual({ topic: 'cari kerja susah', count: 25 });
      await route.fulfill({ status: 503, json: { error: 'Simulasi layanan belum tersedia.' } });
    });
    await page.goto('/');
    const topic = page.getByRole('textbox', { name: 'Topik postingan' });
    await expect(topic).toBeEditable();
    await topic.tap();
    await expect(topic).toBeFocused();
    await topic.fill('');
    await topic.pressSequentially('cari kerja susah');
    await expect(topic).toHaveValue('cari kerja susah');
    await page.getByRole('button', { name: mode === 'demo' ? 'Lihat 25 contoh' : 'Buat 25 postingan' }).tap();
    const notice = page.getByRole('region', { name: 'Mau bahas apa hari ini?' }).getByRole('alert');
    await expect(notice).toContainText(mode === 'demo' ? 'Gunakan mode live' : 'Simulasi layanan');
    await expect(topic).toHaveValue('cari kerja susah');
    expect(sent).toBe(mode === 'demo' ? 0 : 1);
    if (mode === 'demo') {
      await topic.fill(DEMO_TOPIC);
      await expect(notice).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Lihat 25 contoh' })).toBeEnabled();
    }
  });
}
