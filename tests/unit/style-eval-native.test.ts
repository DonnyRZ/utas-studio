import { afterEach, expect, it } from 'vitest';
import { appendFile, mkdtemp, readFile, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { batchPasses, EVALUATION_METHOD, evaluationGate, isNativeReport, type BatchEvaluation } from '../../scripts/eval-style/gate';
import { NativeAuditStore, assertNativeOutputUnchanged, nativeJobAction, requireNativeEpoch } from '../../scripts/eval-style/native';
import { AUDIT_POLICY } from '../../scripts/eval-style/consensus';
import { evaluatedRow } from '../fixtures/consensus-evaluation';

const dirs: string[] = [];
const now = '2026-12-02T00:00:00.000Z';
const topics = Array.from({ length: 100 }, (_, index) => `Prompt ${index}`);
type Report = Omit<BatchEvaluation, 'rows'> & { ownerHash: string; rows: (BatchEvaluation['rows'][number] & { text: string })[] };
function report(promptIndex = 0, passed = true): Report {
  return { evaluationMethod: EVALUATION_METHOD, nativePipelineOnly: true, auditPolicy: AUDIT_POLICY, attempt: 0, auditComplete: true,
    auditCompletedUtc: now, promptIndex, topic: topics[promptIndex], sourceHash: 'source', ownerHash: 'owner', batchId: promptIndex + 1,
    nativeJob: { id: `original-job-${promptIndex}`, kind: 'generate', status: 'done', error: null, endedUtc: now },
    rows: Array.from({ length: 25 }, (_, index) => evaluatedRow(index + 1, `Original text ${index}`, passed)) };
}
async function store() {
  const directory = await mkdtemp(join(tmpdir(), 'utas-eval-native-')); dirs.push(directory);
  const create = () => new NativeAuditStore<Report>(directory, { sourceHash: 'source', ownerHash: 'owner', topics });
  const audits = create(); await audits.load();
  return { directory, audits, create };
}
afterEach(async () => { for (const directory of dirs.splice(0)) {
  if (resolve(dirname(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith('utas-eval-native-')) throw new Error('Unexpected cleanup target');
  await rm(directory, { recursive: true, force: true });
} });

it('never reruns a terminal failed or done native job, but may recover the original active job', () => {
  expect(nativeJobAction({ kind: 'generate', status: 'failed' }, true)).toBe('audit');
  expect(nativeJobAction({ kind: 'generate', status: 'done' }, true)).toBe('audit');
  expect(nativeJobAction({ kind: 'generate', status: 'working' }, true)).toBe('recover');
  expect(nativeJobAction({ kind: 'generate', status: 'queued' }, true)).toBe('recover');
  expect(nativeJobAction({ kind: 'generate', status: 'queued' }, false)).toBe('run');
  expect(() => nativeJobAction({ kind: 'replace', status: 'done' }, true)).toThrow(/original native/);
});
it('retains the first failed complete audit instead of saving a later positive regrade', async () => {
  const { audits, create, directory } = await store();
  const first = report(0, false); await audits.save(first);
  expect(await audits.save(report(0, true))).toEqual(first);
  const resumed = create(); await resumed.load();
  expect(resumed.get(0)).toEqual(first);
  expect(batchPasses(resumed.get(0)!)).toBe(false);
  expect((await readFile(join(directory, 'audit-attempts.ndjson'), 'utf8')).trim().split('\n')).toHaveLength(1);
  expect(JSON.parse(await readFile(join(directory, 'native', '001.json'), 'utf8'))).toEqual(first);
});
it('recovers a missing mirror from the first committed audit without regrading it', async () => {
  const { audits, create, directory } = await store();
  const first = report(); await audits.save(first);
  await unlink(join(directory, '001.json')); await unlink(join(directory, 'native', '001.json'));
  const resumed = create(); await resumed.load();
  expect(JSON.parse(await readFile(join(directory, '001.json'), 'utf8'))).toEqual(first);
  expect(resumed.get(0)).toEqual(first);
});
it('fails closed if a numbered or native immutable mirror is changed', async () => {
  const { audits, create, directory } = await store(); await audits.save(report(0, false));
  await writeFile(join(directory, '001.json'), JSON.stringify(report(0, true)));
  await expect(create().load()).rejects.toThrow(/first native audit was modified/);
});
it('preserves interrupted journal bytes and retains the prior complete failure', async () => {
  const { audits, create, directory } = await store(); await audits.save(report(0, false));
  await appendFile(join(directory, 'audit-attempts.ndjson'), '{"unfinished":');
  const resumed = create(); await resumed.load();
  expect(resumed.get(0)?.rows.every(row => !row.passed)).toBe(true);
  expect((await readdir(directory)).filter(name => name.startsWith('audit-attempts.ndjson.partial-'))).toHaveLength(1);
  await resumed.save(report(1));
  const again = create(); await again.load();
  expect(again.get(1)?.nativeJob.id).toBe('original-job-1');
});
it('rejects conflicting later complete audits instead of relabelling them attempt zero', async () => {
  const { audits, create, directory } = await store(); await audits.save(report(0, false));
  await appendFile(join(directory, 'audit-attempts.ndjson'), JSON.stringify(report(0, true)) + '\n');
  await expect(create().load()).rejects.toThrow(/Conflicting repeated/);
});
it('rejects assisted or unmarked epochs and assisted historical reports', async () => {
  expect(() => requireNativeEpoch({})).toThrow(/Assisted or unmarked/);
  expect(() => requireNativeEpoch({ evaluationMethod: EVALUATION_METHOD, nativePipelineOnly: false })).toThrow();
  const { audits } = await store();
  await expect(audits.save({ ...report(), attempt: 1 } as unknown as Report)).rejects.toThrow(/Native audit/);
  await expect(audits.save({ ...report(), nativePipelineOnly: false } as unknown as Report)).rejects.toThrow(/Native audit/);
  expect(isNativeReport({ ...report(), auditComplete: false })).toBe(false);
  expect(isNativeReport({ ...report(), evaluationMethod: 'native-output-only-v1' })).toBe(false);
});
it.each([
  'e0dd6222fbdd380a4bf47bc7097c0f97c8902dc7bf194c3e475d2f0ef502289a',
  '0138752ad17e6086752b3ef27dc224c5551b638b6e890b037163f3cf5ae4482c',
])('rejects historical clock-prohibiting rubric %s instead of reclassifying its complete reports', rubricSha256 => {
  const historicalPolicy = { ...AUDIT_POLICY,
    rubricSha256 };
  expect(() => requireNativeEpoch({ evaluationMethod: EVALUATION_METHOD, nativePipelineOnly: true,
    auditPolicy: historicalPolicy })).toThrow();
  const historical = { ...report(), auditPolicy: historicalPolicy };
  expect(isNativeReport(historical)).toBe(false);
  expect(batchPasses(historical as unknown as BatchEvaluation)).toBe(false);
});
it('detects changed or added text and changed native status after an immutable audit', () => {
  const first = report();
  const job = { id: first.nativeJob.id, status: 'done' };
  expect(() => assertNativeOutputUnchanged(first, 1, job, first.rows)).not.toThrow();
  expect(() => assertNativeOutputUnchanged(first, 1, job, first.rows.map(row => ({ ...row, text: row.text + ' rewritten' })))).toThrow(/Native output changed/);
  expect(() => assertNativeOutputUnchanged(first, 1, { ...job, status: 'failed' }, first.rows)).toThrow();
  expect(() => assertNativeOutputUnchanged(first, 1, job, first.rows.slice(0, 24))).toThrow();
});
it('requires100 native reports and70 complete successful jobs, not70 assisted outputs', () => {
  const batches = topics.map((_, index) => report(index, index < 70));
  expect(evaluationGate(batches, 'source', topics).complete).toBe(true);
  expect(evaluationGate(batches.slice(0, 70), 'source', topics).complete).toBe(false);
  const historical = structuredClone(batches);
  delete (historical[99] as Partial<Report>).evaluationMethod;
  expect(evaluationGate(historical, 'source', topics).complete).toBe(false);
  batches[0].nativeJob.status = 'failed'; batches[0].nativeJob.error = 'Native job failed.';
  expect(batchPasses(batches[0])).toBe(false);
  expect(evaluationGate(batches, 'source', topics).complete).toBe(false);
});
it('counts a genuinely failed partial native batch as failed, and rejects duplicate job identities', () => {
  const batches = topics.map((_, index) => report(index, index < 70));
  batches[99].nativeJob.status = 'failed'; batches[99].rows = batches[99].rows.slice(0, 12);
  expect(evaluationGate(batches, 'source', topics)).toMatchObject({ complete: true, nativeReports: 100, passingBatches: 70 });
  batches[99].nativeJob.id = batches[0].nativeJob.id;
  expect(evaluationGate(batches, 'source', topics).complete).toBe(false);
});
