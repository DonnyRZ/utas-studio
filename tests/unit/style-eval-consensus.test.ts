import { expect, it } from 'vitest';
import { CRITERIA, combineAssessments, consensusMatches, type AssessmentVote } from '../../scripts/eval-style/consensus';
import { evaluatedRow } from '../fixtures/consensus-evaluation';

const votes = () => structuredClone(evaluatedRow(2, 'Draft evidence.').assessments);
function fail(vote: AssessmentVote, flag: typeof CRITERIA[number], reason: string) {
  vote.assessment![flag] = false; vote.assessment!.reason = reason;
  vote.evidenceAttempts[0].items = [structuredClone(vote.assessment!)];
}

it('requires two complete whole-post passes and retains minority negative flags and reasons', () => {
  const items = votes(); fail(items[2], 'original', 'Distinctive comparison was repeated.');
  const result = combineAssessments(2, items);
  expect(result).toMatchObject({ passed: true, allEvidenceValid: true, validVotes: 3, wholePassVotes: 2 });
  expect(result.flags.original).toEqual({ trueVotes: 2, falseVotes: 1, majority: true });
  expect(result.minorityFindings).toEqual([{ ordinal: 3, flags: ['original'], reason: 'Distinctive comparison was repeated.' }]);
  expect(result.reasons).toEqual([]);
  expect(result.negativeFindings).toEqual(result.minorityFindings);
  expect(items[2].assessment!.original).toBe(false);
});
it('cannot assemble an all-pass post from votes that each fail a different criterion', () => {
  const items = votes();
  fail(items[0], 'relevant', 'Off topic.'); fail(items[1], 'styleFits', 'Generic voice.'); fail(items[2], 'coherent', 'Unclear meaning.');
  const result = combineAssessments(2, items);
  expect(CRITERIA.every(flag => result.flags[flag].majority)).toBe(true);
  expect(result).toMatchObject({ passed: false, allEvidenceValid: true, wholePassVotes: 0 });
  expect(result.negativeFindings.map(item => item.reason)).toEqual(['Off topic.', 'Generic voice.', 'Unclear meaning.']);
  expect(result.reasons).toEqual(expect.arrayContaining(['Vote 1 [relevant]: Off topic.', 'Vote 2 [styleFits]: Generic voice.', 'Vote 3 [coherent]: Unclear meaning.']));
});
it('fails proof when even the losing third vote is missing, failed or invalid', () => {
  for (const change of [(vote: AssessmentVote) => { vote.issues = ['Invalid source quotation.']; },
    (vote: AssessmentVote) => { vote.status = 'failed'; }, (vote: AssessmentVote) => { vote.assessment = undefined; }]) {
    const items = votes(); change(items[2]);
    expect(combineAssessments(2, items)).toMatchObject({ passed: false, allEvidenceValid: false, wholePassVotes: 2 });
  }
});
it('rejects empty, duplicated, missing or rewritten primary judgments independently of metadata', () => {
  for (const change of [(vote: AssessmentVote) => { vote.evidenceAttempts = []; },
    (vote: AssessmentVote) => { vote.evidenceAttempts[0].items.push(structuredClone(vote.assessment!)); },
    (vote: AssessmentVote) => { vote.evidenceAttempts[0].items = []; },
    (vote: AssessmentVote) => { vote.evidenceAttempts[0].items[0].coherent = false; },
    (vote: AssessmentVote) => { vote.evidenceAttempts[0].items[0].reason = 'A different primary reason.'; }]) {
    const items = votes(); change(items[2]);
    expect(combineAssessments(2, items)).toMatchObject({ passed: false, allEvidenceValid: false, validVotes: 2 });
  }
});
it('rejects missing or duplicate vote ordinals rather than selecting a best subset', () => {
  const items = votes();
  expect(combineAssessments(2, items.slice(0, 2)).passed).toBe(false);
  items[2].ordinal = 2;
  expect(combineAssessments(2, items).passed).toBe(false);
  expect(consensusMatches(2, items, combineAssessments(2, items))).toBe(false);
});
it('allows citation metadata repair while preserving the original flags and reason', () => {
  const items = votes();
  items[2].evidenceAttempts[0].items[0].sourceQuote = 'Unusable citation.';
  items[2].evidenceAttempts.push({ kind: 'evidence-repair', items: [structuredClone(items[2].assessment!)], issues: [] });
  expect(combineAssessments(2, items).passed).toBe(true);
});
it('does not accept aggregate metadata whose pass count was forged', () => {
  const items = votes(); fail(items[1], 'original', 'Copied.'); fail(items[2], 'original', 'Copied again.');
  const result = combineAssessments(2, items);
  expect(result.passed).toBe(false);
  expect(consensusMatches(2, items, result)).toBe(true);
  expect(consensusMatches(2, items, { ...result, passed: true, wholePassVotes: 3 })).toBe(false);
});
