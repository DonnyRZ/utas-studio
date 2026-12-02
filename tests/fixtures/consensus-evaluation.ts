import { combineAssessments, type AssessmentVote } from '../../scripts/eval-style/consensus';
import type { IndependentAssessment } from '../../scripts/eval-style/evidence';

export function evaluatedRow(slot: number, text: string, passed = true) {
  const assessment: IndependentAssessment = { slot, relevant: true, styleFits: passed, coherent: true, original: true,
    punctuationValid: true, reason: passed ? 'All criteria satisfied.' : 'Style transfer failed.', relevanceEvidence: text,
    draftQuote: text, sourceId: 1, sourceQuote: 'Source evidence.', peerSlot: null, peerQuote: '' };
  const assessments: AssessmentVote[] = [1, 2, 3].map(ordinal => ({ ordinal: ordinal as 1 | 2 | 3, status: 'complete',
    assessment: structuredClone(assessment), issues: [], evidenceAttempts: [{ kind: 'initial', items: [structuredClone(assessment)], issues: [] }] }));
  const consensus = combineAssessments(slot, assessments);
  return { slot, text, passed, reasons: consensus.reasons, technicalIssues: [], consensus, assessments };
}
