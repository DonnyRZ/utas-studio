import { afterEach, expect, it, vi } from 'vitest';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { PlannedVoteStore, type VoteIdentity, type VoteReview } from '../../scripts/eval-style/audit-votes';
import { evidenceIssues, type EvidenceInput, type IndependentAssessment } from '../../scripts/eval-style/evidence';

const dirs: string[] = [];
const input: EvidenceInput = { userPrompt: 'Keluhan pekerjaan kantor.', references: [{ id: 1, text: 'Rapat sudah selesai.' }],
  drafts: [{ slot: 2, text: 'Lampu kantor mati, tugasnya belum.' }], peerDrafts: [{ slot: 1, text: 'Printer cuti sebelum kertasnya habis.' }] };
const assessment: IndependentAssessment = { slot: 2, relevant: true, styleFits: true, coherent: true, original: true,
  punctuationValid: true, reason: 'Keluhan singkat yang dapat dipahami.', relevanceEvidence: 'tugasnya belum.',
  draftQuote: 'Lampu kantor mati', sourceId: 1, sourceQuote: 'Rapat sudah selesai.', peerSlot: null, peerQuote: '' };
const review = (item = assessment): VoteReview => ({ states: [{ slot: 2, assessment: structuredClone(item), issues: evidenceIssues(input.drafts[0], item, input) }],
  evidenceAttempts: [{ kind: 'initial', items: [structuredClone(item)], issues: [] }] });
async function setup() {
  const directory = await mkdtemp(join(tmpdir(), 'utas-eval-votes-')); dirs.push(directory);
  const store = new PlannedVoteStore(directory);
  const identity: VoteIdentity = { sourceHash: 'source', ownerHash: 'owner', promptIndex: 0, batchId: 1, nativeJobId: 'native-job', slots: [2] };
  const plan = store.plan(identity, input), group = join(directory, 'audit-votes', '001', '2');
  const envelope = { planId: plan.id, sourceHash: identity.sourceHash, ownerHash: identity.ownerHash, inputHash: plan.inputHash, ordinal: 1 };
  return { directory, store, identity, plan, group, envelope };
}
afterEach(async () => { for (const directory of dirs.splice(0)) {
  if (resolve(dirname(directory)) !== resolve(tmpdir()) || !basename(directory).startsWith('utas-eval-votes-')) throw new Error('Unexpected cleanup target');
  await rm(directory, { recursive: true, force: true });
} });

it('commits all three ordinals and the pending claim before invoking the provider callback', async () => {
  const { store, plan, group } = await setup();
  expect(plan.ordinals).toEqual([1, 2, 3]);
  const result = await store.run(plan, 1, async preserveInitial => {
    expect(existsSync(join(group, 'plan.json'))).toBe(true);
    expect(JSON.parse(await readFile(join(group, 'vote-1.pending.json'), 'utf8'))).toMatchObject({ status: 'pending', ordinal: 1, planId: plan.id });
    expect(existsSync(join(group, 'vote-1.result.json'))).toBe(false);
    preserveInitial([assessment]);
    expect(JSON.parse(await readFile(join(group, 'vote-1.initial.json'), 'utf8')).items).toEqual([assessment]);
    return review();
  });
  expect(result.status).toBe('complete');
  expect(JSON.parse(await readFile(join(group, 'vote-1.result.json'), 'utf8'))).toEqual(result);
});
it('reuses a completed negative vote unchanged without requesting a replacement', async () => {
  const { directory, store, plan, group } = await setup();
  const negative = { ...assessment, original: false, reason: 'Specific source wording copied.' };
  const first = await store.run(plan, 1, async () => review(negative));
  const bytes = await readFile(join(group, 'vote-1.result.json'), 'utf8');
  const request = vi.fn(async () => review());
  expect(await new PlannedVoteStore(directory).run(plan, 1, request)).toEqual(first);
  expect(request).not.toHaveBeenCalled();
  expect(await readFile(join(group, 'vote-1.result.json'), 'utf8')).toBe(bytes);
});
it('turns interrupted pending into a failed vote, retaining raw negative initial evidence and never calling again', async () => {
  const { directory, plan, group, envelope } = await setup();
  const negative = { ...assessment, coherent: false, reason: 'The metaphor cannot be understood.' };
  await writeFile(join(group, 'vote-1.pending.json'), JSON.stringify({ ...envelope, status: 'pending', startedUtc: '2026-12-02T00:00:00Z' }));
  await writeFile(join(group, 'vote-1.initial.json'), JSON.stringify({ ...envelope, recordedUtc: '2026-12-02T00:00:01Z', items: [negative] }));
  const request = vi.fn(async () => review());
  const recovered = await new PlannedVoteStore(directory).run(plan, 1, request);
  expect(recovered).toMatchObject({ status: 'failed', failure: 'interrupted-pending', initialItems: [negative] });
  expect(request).not.toHaveBeenCalled();
  expect(await new PlannedVoteStore(directory).run(plan, 1, request)).toEqual(recovered);
});
it('preserves a failed provider attempt as failed instead of rerolling it on resume', async () => {
  const { store, plan, directory } = await setup();
  const first = await store.run(plan, 1, async preserveInitial => { preserveInitial([assessment]); throw new Error('request failed'); });
  expect(first).toMatchObject({ status: 'failed', failure: 'request-failed', initialItems: [assessment] });
  const request = vi.fn(async () => review());
  expect(await new PlannedVoteStore(directory).run(plan, 1, request)).toEqual(first); expect(request).not.toHaveBeenCalled();
});
it('rejects changed input/source/native identity and modified completed provenance before any callback', async () => {
  const { store, plan, group } = await setup();
  expect(() => store.plan(plan.identity, { ...input, userPrompt: 'Changed request.' })).toThrow(/different input/);
  expect(() => store.plan({ ...plan.identity, sourceHash: 'another-source' }, input)).toThrow(/different input/);
  expect(() => store.plan({ ...plan.identity, nativeJobId: 'new-job' }, input)).toThrow(/different input/);
  const first = await store.run(plan, 1, async () => review());
  await writeFile(join(group, 'vote-1.result.json'), JSON.stringify({ ...first, inputHash: 'changed' }));
  const request = vi.fn(async () => review());
  await expect(store.run(plan, 1, request)).rejects.toThrow(/identity/); expect(request).not.toHaveBeenCalled();
});
it('does not convert an actively running vote into a concurrent failed vote or request', async () => {
  const { store, plan } = await setup(); let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  const first = store.run(plan, 1, async () => { await pending; return review(); });
  const second = vi.fn(async () => review());
  await expect(store.run(plan, 1, second)).rejects.toThrow(/already running/); expect(second).not.toHaveBeenCalled();
  release(); expect((await first).status).toBe('complete');
});
it('does not recreate a deleted predeclared plan after a vote was requested', async () => {
  const { store, plan, group } = await setup();
  await store.run(plan, 1, async () => review());
  await unlink(join(group, 'plan.json'));
  expect(() => store.plan(plan.identity, input)).toThrow(/without their immutable predeclared plan/);
});
it('permits one quotation repair without changing a primary substantive decision', async () => {
  const { store, plan } = await setup();
  const initial = { ...assessment, coherent: false, reason: 'Metaphor failed.', sourceQuote: 'Incorrect citation.' };
  const corrected = { ...initial, sourceQuote: assessment.sourceQuote };
  const result = await store.run(plan, 1, async preserveInitial => {
    preserveInitial([initial]);
    return { states: [{ slot: 2, assessment: corrected, issues: [] }], evidenceAttempts: [
      { kind: 'initial', items: [initial], issues: [{ slot: 2, issues: ['Invalid citation.'] }] },
      { kind: 'evidence-repair', items: [corrected], issues: [] },
    ] };
  });
  expect(result.status).toBe('complete'); expect(result.review!.states[0].assessment!.coherent).toBe(false);
});
it('fails proof if a callback reverses a primary decision or creates a missing judgment during repair', async () => {
  for (const missing of [false, true]) {
    const { store, plan } = await setup();
    const initial = { ...assessment, coherent: false, reason: 'Meaning failed.' };
    const result = await store.run(plan, 1, async preserveInitial => {
      const items = missing ? [] : [initial]; preserveInitial(items);
      return { states: [{ slot: 2, assessment, issues: [] }], evidenceAttempts: [
        { kind: 'initial', items, issues: [] }, { kind: 'evidence-repair', items: [assessment], issues: [] },
      ] };
    });
    expect(result.status).toBe('failed'); expect(result.initialItems).toEqual(missing ? [] : [initial]);
  }
});
