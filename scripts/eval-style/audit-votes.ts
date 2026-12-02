import { closeSync, existsSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { EVALUATION_METHOD } from './gate';
import { POLICY, type VoteOrdinal } from './consensus';
import { evidenceIssues, independentAssessmentSchema, type EvidenceAttempt, type EvidenceInput, type IndependentAssessment } from './evidence';
import { CRITERIA } from './consensus';

export type VoteIdentity = { sourceHash: string; ownerHash: string; promptIndex: number; batchId: number;
  nativeJobId: string; slots: number[] };
export type VotePlan = { id: string; evaluationMethod: typeof EVALUATION_METHOD; policy: typeof POLICY;
  ordinals: [1, 2, 3]; identity: VoteIdentity; inputHash: string; input: EvidenceInput; createdUtc: string };
export type VoteReview = { states: { slot: number; assessment?: IndependentAssessment; issues: string[] }[];
  evidenceAttempts: EvidenceAttempt[] };
export type StoredVote = { planId: string; sourceHash: string; ownerHash: string; inputHash: string; ordinal: VoteOrdinal;
  status: 'complete' | 'failed'; startedUtc: string; completedUtc: string;
  failure?: 'interrupted-pending' | 'request-failed'; initialItems?: IndependentAssessment[]; review?: VoteReview };

const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
function immutableJson(file: string, value: unknown) {
  const temporary = `${file}.tmp-${process.pid}-${randomUUID()}`;
  const fd = openSync(temporary, 'wx', 0o600);
  try { writeFileSync(fd, JSON.stringify(value, null, 2)); fsyncSync(fd); }
  finally { closeSync(fd); }
  try { linkSync(temporary, file); }
  finally { unlinkSync(temporary); }
}
const read = <T>(file: string) => JSON.parse(readFileSync(file, 'utf8')) as T;

/** Exclusive evaluator lock is held by the caller. Files are never overwritten. */
export class PlannedVoteStore {
  private active = new Set<string>();
  constructor(private readonly directory: string) {}

  private groupDirectory(identity: VoteIdentity) {
    if (!Number.isInteger(identity.promptIndex) || identity.promptIndex < 0 || identity.promptIndex >= 100 ||
        !Number.isInteger(identity.batchId) || identity.batchId < 1 || !identity.nativeJobId ||
        !identity.sourceHash || !identity.ownerHash || identity.slots.length < 1 || identity.slots.length > 5 ||
        new Set(identity.slots).size !== identity.slots.length || identity.slots.some(slot => !Number.isInteger(slot) || slot < 1 || slot > 25)) {
      throw new Error('Invalid fixed audit-vote identity.');
    }
    return resolve(this.directory, 'audit-votes', String(identity.promptIndex + 1).padStart(3, '0'), identity.slots.join('-'));
  }

  plan(identity: VoteIdentity, input: EvidenceInput): VotePlan {
    if (input.drafts.length !== identity.slots.length || input.drafts.some((draft, index) => draft.slot !== identity.slots[index]) ||
        input.drafts.length + input.peerDrafts.length > 25 ||
        new Set([...input.drafts, ...input.peerDrafts].map(item => item.slot)).size !== input.drafts.length + input.peerDrafts.length) {
      throw new Error('Fixed vote input does not match its target identity or peer bounds.');
    }
    const directory = this.groupDirectory(identity); mkdirSync(directory, { recursive: true });
    const inputHash = hash(input), id = hash({ identity, inputHash, evaluationMethod: EVALUATION_METHOD, policy: POLICY });
    const file = resolve(directory, 'plan.json');
    if (existsSync(file)) {
      const existing = read<VotePlan>(file);
      if (existing.id !== id || existing.evaluationMethod !== EVALUATION_METHOD || existing.policy !== POLICY ||
          JSON.stringify(existing.ordinals) !== '[1,2,3]' || hash(existing.input) !== inputHash ||
          JSON.stringify(existing.identity) !== JSON.stringify(identity) || existing.inputHash !== inputHash) {
        throw new Error('An immutable vote plan already exists with different input, source, identity, or method.');
      }
      return existing;
    }
    if (readdirSync(directory).some(name => /^vote-[123]\.(?:pending|initial|result)\.json$/.test(name))) {
      throw new Error('Vote artifacts exist without their immutable predeclared plan; do not recreate it after the calls.');
    }
    const plan: VotePlan = { id, evaluationMethod: EVALUATION_METHOD, policy: POLICY, ordinals: [1, 2, 3],
      identity: structuredClone(identity), inputHash, input: structuredClone(input), createdUtc: new Date().toISOString() };
    immutableJson(file, plan); return plan;
  }

  async run(plan: VotePlan, ordinal: VoteOrdinal,
    request: (preserveInitial: (items: IndependentAssessment[]) => void) => Promise<VoteReview>): Promise<StoredVote> {
    if (![1, 2, 3].includes(ordinal)) throw new Error('Only the three preplanned vote ordinals are allowed.');
    const fixed = this.plan(plan.identity, plan.input);
    if (fixed.id !== plan.id) throw new Error('Vote plan identity changed.');
    const directory = this.groupDirectory(plan.identity), prefix = resolve(directory, `vote-${ordinal}`);
    const pendingFile = prefix + '.pending.json', resultFile = prefix + '.result.json', initialFile = prefix + '.initial.json';
    if (this.active.has(prefix)) throw new Error('This planned vote is already running; no concurrent reroll is allowed.');
    const same = (value: { planId: string; sourceHash: string; ownerHash: string; inputHash: string; ordinal: VoteOrdinal }) =>
      value.planId === plan.id && value.sourceHash === plan.identity.sourceHash && value.ownerHash === plan.identity.ownerHash &&
      value.inputHash === plan.inputHash && value.ordinal === ordinal;
    const initial = () => {
      if (!existsSync(initialFile)) return undefined;
      const saved = read<{ planId: string; sourceHash: string; ownerHash: string; inputHash: string; ordinal: VoteOrdinal;
        items: IndependentAssessment[] }>(initialFile);
      if (!same(saved) || !independentAssessmentSchema.safeParse({ items: saved.items }).success) throw new Error('Immutable initial vote identity or schema changed.');
      return saved.items;
    };
    if (existsSync(resultFile)) {
      const saved = read<StoredVote>(resultFile);
      const pending = existsSync(pendingFile) ? read<{ planId: string; sourceHash: string; ownerHash: string; inputHash: string;
        ordinal: VoteOrdinal; status: string; startedUtc: string }>(pendingFile) : undefined;
      if (!same(saved) || !['complete', 'failed'].includes(saved.status) || !pending || !same(pending) ||
          pending.status !== 'pending' || saved.startedUtc !== pending.startedUtc || !Number.isFinite(Date.parse(saved.completedUtc)) ||
          JSON.stringify(saved.initialItems) !== JSON.stringify(initial())) throw new Error('Immutable vote result identity, pending claim, or initial response changed.');
      this.validateReview(plan, saved); return saved;
    }
    const identity = { planId: plan.id, sourceHash: plan.identity.sourceHash, ownerHash: plan.identity.ownerHash,
      inputHash: plan.inputHash, ordinal };
    if (existsSync(pendingFile)) {
      const pending = read<typeof identity & { status: string; startedUtc: string }>(pendingFile);
      if (!same(pending) || pending.status !== 'pending' || !Number.isFinite(Date.parse(pending.startedUtc))) throw new Error('Pending vote identity changed.');
      const failed: StoredVote = { ...identity, status: 'failed', startedUtc: pending.startedUtc,
        completedUtc: new Date().toISOString(), failure: 'interrupted-pending', initialItems: initial() };
      immutableJson(resultFile, failed); return failed;
    }
    const startedUtc = new Date().toISOString();
    immutableJson(pendingFile, { ...identity, status: 'pending', startedUtc });
    this.active.add(prefix);
    try {
      const preserveInitial = (items: IndependentAssessment[]) => {
        if (!independentAssessmentSchema.safeParse({ items }).success) throw new Error('Initial vote schema invalid.');
        const existing = initial();
        if (existing) {
          if (JSON.stringify(existing) !== JSON.stringify(items)) throw new Error('An initial vote cannot be replaced.');
          return;
        }
        immutableJson(initialFile, { ...identity, recordedUtc: new Date().toISOString(), items });
      };
      let result: StoredVote;
      try {
        const review = await request(preserveInitial);
        if (!initial()) preserveInitial(review.evidenceAttempts[0]?.items ?? []);
        result = { ...identity, status: 'complete', startedUtc, completedUtc: new Date().toISOString(), initialItems: initial(), review };
        this.validateReview(plan, result);
      } catch {
        result = { ...identity, status: 'failed', startedUtc, completedUtc: new Date().toISOString(), failure: 'request-failed', initialItems: initial() };
      }
      immutableJson(resultFile, result); return result;
    } finally { this.active.delete(prefix); }
  }

  private validateReview(plan: VotePlan, result: StoredVote) {
    if (result.status === 'failed') {
      if (result.review || !['interrupted-pending', 'request-failed'].includes(result.failure ?? '')) throw new Error('Malformed failed planned vote.');
      return;
    }
    const review = result.review;
    if (!review || !Array.isArray(review.states) || !Array.isArray(review.evidenceAttempts) || review.evidenceAttempts.length < 1 ||
        review.states.length !== plan.identity.slots.length || plan.identity.slots.some(slot => review.states.filter(state => state.slot === slot).length !== 1) ||
        !result.initialItems || JSON.stringify(review.evidenceAttempts[0].items) !== JSON.stringify(result.initialItems)) {
      throw new Error('Malformed complete planned vote.');
    }
    for (const state of review.states) {
      const first = result.initialItems.filter(item => item.slot === state.slot);
      if (state.assessment && (first.length !== 1 || CRITERIA.some(flag => state.assessment![flag] !== first[0][flag]) ||
          state.assessment.reason !== first[0].reason)) throw new Error('Metadata repair cannot create or reverse a substantive vote.');
      const draft = plan.input.drafts.find(item => item.slot === state.slot)!;
      const actual = evidenceIssues(draft, state.assessment, plan.input);
      if (!Array.isArray(state.issues) || state.issues.some(issue => typeof issue !== 'string') ||
          actual.some(issue => !state.issues.includes(issue))) throw new Error('Stored vote concealed invalid evidence.');
    }
  }
}
