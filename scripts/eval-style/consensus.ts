import { independentAssessmentSchema, type EvidenceAttempt, type IndependentAssessment } from './evidence';

export const POLICY = 'three-planned-votes-whole-post-majority-v1' as const;
export const PLANNED_VOTES = 3 as const;
export const AUDIT_POLICY = { policy: POLICY, plannedVotes: 3, wholePostVotesRequired: 2, targetGroupSize: 5,
  rubricSha256: '9974e57425af53bb694fab018bef105bde66865febf53aff9bc88641bfb91edd' } as const;
export const CRITERIA = ['relevant', 'styleFits', 'coherent', 'original', 'punctuationValid'] as const;
export type Criterion = typeof CRITERIA[number];
export type VoteOrdinal = 1 | 2 | 3;
export type AssessmentVote = { ordinal: VoteOrdinal; status: 'complete' | 'failed'; assessment?: IndependentAssessment;
  issues: string[]; evidenceAttempts: EvidenceAttempt[] };
export type Finding = { ordinal: VoteOrdinal; flags: Criterion[]; reason: string };
export type Consensus = { policy: typeof POLICY; plannedVotes: 3; validVotes: number; allEvidenceValid: boolean;
  wholePassVotes: number; flags: Record<Criterion, { trueVotes: number; falseVotes: number; majority: boolean }>;
  passed: boolean; reasons: string[]; negativeFindings: Finding[]; minorityFindings: Finding[] };

/** Evidence validity is mandatory for every planned vote, including the losing vote. */
export function combineAssessments(slot: number, votes: AssessmentVote[]): Consensus {
  const reasons: string[] = [];
  const fixedPlan = votes.length === PLANNED_VOTES && [1, 2, 3].every(ordinal => votes.filter(vote => vote.ordinal === ordinal).length === 1);
  if (!fixedPlan) reasons.push('Evidence: Exactly three uniquely numbered planned votes are required.');
  const valid = votes.filter(vote => {
    const unique = [1, 2, 3].includes(vote.ordinal) && votes.filter(item => item.ordinal === vote.ordinal).length === 1;
    const parsed = independentAssessmentSchema.shape.items.element.safeParse(vote.assessment);
    const history = vote.evidenceAttempts;
    const initial = Array.isArray(history) && history[0]?.kind === 'initial' && Array.isArray(history[0]?.items) ?
      history[0].items.filter(item => item.slot === slot) : [];
    const genuinePrimary = initial.length === 1 && independentAssessmentSchema.shape.items.element.safeParse(initial[0]).success &&
      parsed.success && CRITERIA.every(flag => parsed.data[flag] === initial[0][flag]) && parsed.data.reason === initial[0].reason;
    const usable = unique && vote.status === 'complete' && parsed.success && parsed.data.slot === slot &&
      Array.isArray(vote.issues) && vote.issues.length === 0 && genuinePrimary;
    if (!usable) reasons.push(`Evidence: Planned vote ${vote.ordinal} is missing, failed, duplicated, or has invalid proof.`);
    return usable;
  });
  const flags = Object.fromEntries(CRITERIA.map(flag => {
    const trueVotes = valid.filter(vote => vote.assessment![flag]).length;
    return [flag, { trueVotes, falseVotes: valid.length - trueVotes, majority: trueVotes >= 2 }];
  })) as Consensus['flags'];
  const wholePassVotes = valid.filter(vote => CRITERIA.every(flag => vote.assessment![flag])).length;
  const allEvidenceValid = fixedPlan && valid.length === PLANNED_VOTES;
  if (wholePassVotes < 2) reasons.push(`Consensus: Only ${wholePassVotes} of three planned votes passed every whole-post criterion; two are required.`);
  const negativeFindings = votes.flatMap(vote => {
    if (!vote.assessment) return [];
    const failed = CRITERIA.filter(flag => vote.assessment![flag] === false);
    return failed.length ? [{ ordinal: vote.ordinal, flags: failed, reason: vote.assessment.reason }] : [];
  });
  const minorityFindings = negativeFindings.flatMap(finding => {
    const minority = finding.flags.filter(flag => flags[flag].majority);
    return minority.length ? [{ ...finding, flags: minority }] : [];
  });
  const passed = allEvidenceValid && wholePassVotes >= 2;
  if (!passed) for (const finding of negativeFindings) {
    reasons.push(`Vote ${finding.ordinal} [${finding.flags.join(',')}]: ${finding.reason}`);
  }
  return { policy: POLICY, plannedVotes: PLANNED_VOTES, validVotes: valid.length, allEvidenceValid,
    wholePassVotes, flags, passed, reasons,
    negativeFindings, minorityFindings };
}

/** Recompute aggregate metadata; a fabricated consensus cannot admit a row. */
export function consensusMatches(slot: number, votes: unknown, consensus: unknown): votes is AssessmentVote[] {
  if (!Array.isArray(votes) || votes.length !== 3 || ![1, 2, 3].every(ordinal => votes.filter(vote => vote?.ordinal === ordinal).length === 1) ||
      votes.some(vote => !vote || ![1, 2, 3].includes(vote.ordinal) ||
      !['complete', 'failed'].includes(vote.status) || !Array.isArray(vote.issues) ||
      vote.issues.some((issue: unknown) => typeof issue !== 'string') || !Array.isArray(vote.evidenceAttempts))) return false;
  return JSON.stringify(combineAssessments(slot, votes)) === JSON.stringify(consensus);
}
