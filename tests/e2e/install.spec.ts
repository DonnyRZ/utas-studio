import { devices, expect, test, type Page } from '@playwright/test';
import { freeWritingVersion } from '../../src/domain/free-writing';

test.use({ ...devices['Pixel 5'] });

async function setup(page: Page, options: { mode?: string; native?: boolean } = {}) {
  await page.route('**/api/state', route => route.fulfill({ json: {
    mode: 'live', examples: [], active: null, styles: freeWritingVersion,
    history: [], running: null, analysis: null,
  } }));
  await page.addInitScript(({ mode, native }) => {
    const original = window.matchMedia.bind(window);
    const modes = new Map<string, MediaQueryList>();
    const testWindow = window as typeof window & {
      changeDisplayMode: (mode: string) => void;
      offerInstallation: (outcome: string, fails?: boolean) => void;
      installCalls: number;
    };
    testWindow.installCalls = 0;
    window.matchMedia = query => {
      if (!query.includes('display-mode')) return original(query);
      if (!modes.has(query)) {
        const item = new EventTarget() as MediaQueryList;
        Object.defineProperties(item, { media: { value: query }, matches: { value: query === `(display-mode: ${mode})`, writable: true } });
        modes.set(query, item);
      }
      return modes.get(query)!;
    };
    testWindow.changeDisplayMode = value => {
      for (const item of modes.values()) {
        Object.defineProperty(item, 'matches', { value: item.media === `(display-mode: ${value})`, writable: true });
        item.dispatchEvent(new Event('change'));
      }
    };
    Object.defineProperty(navigator, 'install', { configurable: true, value: native ? async () => { testWindow.installCalls++; } : undefined });
    testWindow.offerInstallation = (outcome, fails) => {
      const event = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(event, {
        prompt: async () => { testWindow.installCalls++; if (fails) throw new Error('Test browser failure'); },
        userChoice: Promise.resolve({ outcome }),
      });
      window.dispatchEvent(event);
    };
  }, { mode: options.mode ?? 'browser', native: options.native ?? false });
  await page.goto('/');
}

const entry = (page: Page) => page.getByRole('button', { name: 'Tampilan aplikasi', exact: true });
const install = (page: Page) => page.getByRole('button', { name: 'Pasang atau buka aplikasi', exact: true });

test('penerimaan dialog Chrome tidak dianggap sebagai jendela aplikasi', async ({ page }) => {
  await setup(page);
  await entry(page).click();
  await expect(install(page)).toHaveCount(0);
  await page.evaluate(() => (window as any).offerInstallation('accepted'));
  await install(page).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('buka Utas Studio dari ikon');
  await expect(install(page)).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).installCalls)).toBe(1);
  await page.evaluate(() => window.dispatchEvent(new Event('appinstalled')));
  await expect(entry(page)).toBeVisible();
  await expect(page.getByRole('dialog')).toBeVisible();
  // Only an actual display-mode change hides installation recovery.
  await page.evaluate(() => (window as any).changeDisplayMode('standalone'));
  await expect(entry(page)).toHaveCount(0);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.evaluate(() => (window as any).changeDisplayMode('browser'));
  await expect(entry(page)).toBeVisible();
});

test('pembatalan dan kegagalan dapat dipulihkan dengan tawaran Chrome baru', async ({ page }) => {
  await setup(page);
  await entry(page).click();
  await page.evaluate(() => (window as any).offerInstallation('dismissed'));
  await install(page).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('dibatalkan');
  await page.evaluate(() => (window as any).offerInstallation('accepted', true));
  await install(page).click();
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('belum dapat membuka pemasangan');
  await page.evaluate(() => (window as any).offerInstallation('accepted'));
  await expect(install(page)).toBeEnabled();
  expect(await page.evaluate(() => (window as any).installCalls)).toBe(2);
});

test('Web Install API dipanggil langsung saat ketukan dan tetap memeriksa mode aktual', async ({ page }) => {
  await setup(page, { native: true });
  await entry(page).tap();
  await install(page).tap();
  expect(await page.evaluate(() => (window as any).installCalls)).toBe(1);
  await expect(page.getByRole('dialog').getByRole('status')).toContainText('Buka Utas Studio dari ikon');
  await expect(entry(page)).toBeVisible();
});

for (const mode of ['standalone', 'fullscreen', 'window-controls-overlay']) {
  test(`pemulihan pemasangan tidak muncul saat mode ${mode}`, async ({ page }) => {
    await setup(page, { mode, native: true });
    await expect(page.getByRole('textbox', { name: 'Topik postingan' })).toBeEditable();
    await expect(entry(page)).toHaveCount(0);
  });
}
