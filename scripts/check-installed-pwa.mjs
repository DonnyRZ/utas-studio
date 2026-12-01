// Explicit local Chrome test; never run on the VPS runner or as a required CI job.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const base = new URL(process.env.UTAS_E2E_BASE_URL ?? 'http://127.0.0.1:3000/');
if (!['127.0.0.1', 'localhost'].includes(base.hostname)) throw new Error('Use a local app build.');
await mkdir('test-results', { recursive: true });
const profile = await mkdtemp(resolve('test-results/native-pwa-profile-'));
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome', headless: false,
  args: ['--start-minimized', '--window-position=-32000,-32000'],
});
const cdp = await context.browser().newBrowserCDPSession();
let installed = false;
try {
  // Only API state is a fixture. Chrome owns installation, the window, and display-mode.
  await context.route('**/api/**', route => route.request().url().endsWith('/api/state')
    ? route.fulfill({ json: { mode: 'live', examples: [], active: null,
      styles: { id: 0, blueprint: { profiles: [], checks: [], sourceCount: 0 } },
      history: [], running: null, analysis: null } }) : route.abort());
  const initial = await context.newPage();
  await initial.goto(base.href);
  assert(await initial.evaluate(() => matchMedia('(display-mode: browser)').matches));
  await cdp.send('PWA.install', { manifestId: base.href, installUrlOrBundleUrl: base.href });
  installed = true;
  // CDP installs may default to browser display. Set Chrome's real app-window preference,
  // rather than faking matchMedia or calling the page Fullscreen API.
  await cdp.send('PWA.changeAppUserSettings', { manifestId: base.href, displayMode: 'standalone' });
  await cdp.send('PWA.launch', { manifestId: base.href });
  for (const info of (await cdp.send('Target.getTargets')).targetInfos.filter(info => info.type === 'page')) {
    const { windowId } = await cdp.send('Browser.getWindowForTarget', { targetId: info.targetId });
    await cdp.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'minimized' } });
  }
  let app;
  for (let attempt = 0; attempt < 30 && !app; attempt++) {
    for (const candidate of context.pages()) {
      if (candidate.url().startsWith(base.href) && await candidate.evaluate(() =>
        matchMedia('(display-mode: standalone)').matches).catch(() => false)) { app = candidate; break; }
    }
    if (!app) await new Promise(resolve => setTimeout(resolve, 100));
  }
  assert(app, 'No actual standalone window was found.');
  const display = await app.evaluate(() => ({ standalone: matchMedia('(display-mode: standalone)').matches,
    browser: matchMedia('(display-mode: browser)').matches, fullscreenApi: document.fullscreenElement !== null }));
  assert(display.standalone && !display.browser && !display.fullscreenApi);
  await app.getByRole('link', { name: 'Gaya Penulisan' }).click();
  await app.waitForURL('**/gaya');
  assert(await app.evaluate(() => matchMedia('(display-mode: standalone)').matches));
  assert.equal(await app.getByRole('button', { name: 'Tampilan aplikasi', exact: true }).count(), 0);
  const result = { chrome: context.browser().version(), display,
    afterNavigationStandalone: true, os: process.platform, androidHardwareTested: false,
    chromeWindowPreferenceSetByTest: true, serverWrites: 0, paidRequests: 0 };
  await writeFile('test-results/installed-pwa-result.json', JSON.stringify(result, null, 2));
  console.log(JSON.stringify(result));
} finally {
  try { if (installed) await cdp.send('PWA.uninstall', { manifestId: base.href }); }
  finally { await context.close(); }
}
