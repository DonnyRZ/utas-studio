import { expect, type Locator, type Page, type TestInfo } from '@playwright/test';
import { freeWritingVersion, FREE_WRITING } from '../../src/domain/free-writing';
import type { Batch, Blueprint, Job, Studio } from '../../src/domain/types';

export const topic = 'Cari kerja susah';
export const studioState = (): Studio => ({
  mode: 'live', examples: [], active: null, styles: freeWritingVersion,
  history: [], running: null, analysis: null,
});
export const batchState = (count: number, id = 1): Batch => ({
  id, topic, targetCount: 25, versionId: 0, profiles: [FREE_WRITING], createdAt: new Date().toISOString(),
  drafts: Array.from({ length: count }, (_, i) => ({
    slot: i + 1, profile: FREE_WRITING, angle: 'Lamaran kerja', device: '',
    text: i === 0 ? 'Lowongan junior minta tiga tahun pengalaman. Aku harus lulus dari mesin waktu juga.'
      : `Lamaran ke-${i + 1} tetap belum dibalas. Yang rajin follow-up cuma aplikasi yang nagih langganan.`,
  })),
});
export const jobState = (kind: Job['kind'], overrides: Partial<Job> = {}): Job => ({
  id: kind, kind, status: 'working', batchId: kind === 'analyze' ? null : 1,
  slot: kind === 'replace' ? 1 : null, phase: 'Memeriksa relevansi', completed: 12, total: 25,
  error: null, result: null, ...overrides,
});
export const blueprint: Blueprint = {
  sourceCount: 2, checks: [], profiles: [
    {
      name: 'Humor observasi', summary: 'Observasi pendek dari hal sehari-hari.', minEmoji: 0, maxEmoji: 2,
      maxCharacters: 500, miniExample: 'Niat cek stok. Tahu-tahu sudah tutup toko.',
      rules: [
        { dimension: 'Pembuka', instruction: 'Mulai dari detail yang dikenal pembaca.', core: true,
          evidence: [{ id: 1, revision: 1, quote: 'Katanya cuma cek stok.' }] },
        { dimension: 'Humor', instruction: 'Beri sedikit belokan di penutup.', core: false, evidence: [] },
      ],
    },
  ],
};

export async function checkSheet(page: Page, sheet: Locator) {
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveCSS('position', 'fixed');
  await expect(sheet).toHaveCSS('border-top-left-radius', '23px');
  await expect.poll(async () => {
    const box = await sheet.boundingBox();
    return box && Math.abs(box.y + box.height - page.viewportSize()!.height);
  }).toBeLessThan(2);
  expect((await sheet.boundingBox())?.x).toBe(0);
}

export async function capture(page: Page, testInfo: TestInfo, name: string) {
  if (process.env.UTAS_CAPTURE_MOBILE !== '1') return;
  await page.screenshot({ path: testInfo.outputPath(`${name}.png`), animations: 'disabled' });
}
