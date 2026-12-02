import { expect, test, type Page } from '@playwright/test';
import type { Example, LibraryDetail, StyleLibrary } from '../../src/domain/types';
import { blueprint, capture, studioState } from './mobile-support';

test.use({ isMobile: true, hasTouch: true });
const longName = 'Gaya ' + 'X'.repeat(75);
const references: Example[] = Array.from({ length: 200 }, (_, index) => ({
  id: index + 1, revision: 1, text: `Referensi ${index + 1}.\n\nBaris kosong tetap berada di dalam satu utas.`,
}));
const library: StyleLibrary = { id: 41, name: longName, exampleCount: 200, versionId: 51, ready: true };
const detail: LibraryDetail = { library, examples: references, active: { id: 51,
  blueprint: { ...blueprint, sources: references } }, analysis: null };
const fits = (page: Page) => page.evaluate(() => ({ viewport: innerWidth, page: document.documentElement.scrollWidth }));

for (const width of [320, 393]) test.describe(`gaya pada lebar ${width}`, () => {
  test.use({ viewport: { width, height: 851 } });

  test('nama 80 karakter dan 200 referensi tetap terbaca dan terjangkau', async ({ page }, testInfo) => {
    expect(longName.length).toBe(80);
    await page.route('**/api/state', route => route.fulfill({ json: { ...studioState(), libraries: [library] } }));
    await page.route('**/api/styles/41', route => route.fulfill({ json: detail }));
    await page.goto('/gaya');
    await expect(page.getByRole('button', { name: /^Gaya X/ })).toBeVisible();
    expect((await fits(page)).page).toBe(width);
    await page.getByRole('button', { name: /^Gaya X/ }).click();
    await expect(page.getByRole('heading', { name: longName, exact: true })).toBeVisible();
    await capture(page, testInfo, 'long-style-name');
    await testInfo.attach('detail-dimensions.json', { body: JSON.stringify(await fits(page)), contentType: 'application/json' });
    expect((await fits(page)).page).toBe(width);
    const articles = page.getByRole('region', { name: 'Pustaka contoh' }).getByRole('article');
    await expect(articles).toHaveCount(200);
    await articles.last().scrollIntoViewIfNeeded();
    await expect(articles.last()).toContainText('Referensi 200.');
    await expect(articles.last().getByRole('button', { name: 'Edit', exact: true })).toBeVisible();
    await expect(articles.last().getByRole('button', { name: 'Hapus', exact: true })).toBeVisible();
    expect((await fits(page)).page).toBe(width);
    await capture(page, testInfo, 'reference-200');
  });

  test('memuat, gagal, kosong, dan kegagalan membuka gaya punya jalur kembali', async ({ page }, testInfo) => {
    let release!: () => void;
    const held = new Promise<void>(resolve => { release = resolve; });
    let failing = true;
    let catalog: StyleLibrary[] = [];
    let detailAttempts = 0;
    await page.route('**/api/state', async route => {
      await held;
      await route.fulfill(failing ? { status: 503, json: { error: 'Simulasi pustaka belum tersedia.' } }
        : { json: { ...studioState(), libraries: catalog } });
    });
    await page.route('**/api/styles/41', route => {
      detailAttempts++;
      return route.fulfill(detailAttempts === 1 ? { status: 503, json: { error: 'Simulasi detail gagal dimuat.' } } : { json: detail });
    });
    await page.goto('/gaya', { waitUntil: 'domcontentloaded' });
    await expect(page.getByText('Memuat Utas Studio…', { exact: true })).toBeVisible();
    await capture(page, testInfo, 'library-loading');
    expect((await fits(page)).page).toBe(width);
    release();
    await expect(page.getByText('Simulasi pustaka belum tersedia.', { exact: true })).toBeVisible();
    await capture(page, testInfo, 'library-failure');
    expect((await fits(page)).page).toBe(width);
    failing = false;
    await page.getByRole('button', { name: 'Coba lagi', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'Kumpulkan gaya yang kamu suka' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Buat gaya pertama' })).toBeVisible();
    await capture(page, testInfo, 'library-empty');
    expect((await fits(page)).page).toBe(width);
    catalog = [library];
    await page.reload();
    await page.getByRole('button', { name: /^Gaya X/ }).click();
    await expect(page.getByText('Simulasi detail gagal dimuat.', { exact: true })).toBeVisible();
    await capture(page, testInfo, 'library-detail-failure');
    await expect(page.getByText('Membuka gaya…', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Coba buka lagi', exact: true }).click();
    await expect(page.getByRole('heading', { name: longName, exact: true })).toBeVisible();
    expect(detailAttempts).toBe(2);
  });
});
