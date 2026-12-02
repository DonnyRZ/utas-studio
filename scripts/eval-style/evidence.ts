import { z } from 'zod';
import { exactQuote, normalize } from '../../src/domain/text';

export const independentAssessmentSchema = z.object({ items: z.array(z.object({
  slot: z.number().int(), relevant: z.boolean(), styleFits: z.boolean(), coherent: z.boolean(),
  original: z.boolean(), punctuationValid: z.boolean(), reason: z.string(), relevanceEvidence: z.string(), draftQuote: z.string(),
  sourceId: z.number().int(), sourceQuote: z.string(), peerSlot: z.number().int().nullable(), peerQuote: z.string(),
})) });
export type IndependentAssessment = z.infer<typeof independentAssessmentSchema>['items'][number];
export type EvidenceText = { slot: number; text: string };
export type EvidenceInput = { userPrompt: string; drafts: EvidenceText[]; references: { id: number; text: string }[];
  peerDrafts: EvidenceText[] };
type EvidenceState = { assessment?: IndependentAssessment; issues: string[] };
export type EvidenceAttempt = { kind: 'initial' | 'evidence-repair'; items: IndependentAssessment[];
  issues: { slot: number; issues: string[] }[] };

export function evidenceIssues(draft: EvidenceText, assessment: IndependentAssessment | undefined, input: EvidenceInput) {
  if (!assessment) return ['Independent assessment missing or duplicated.'];
  const issues: string[] = [];
  if (assessment.slot !== draft.slot) issues.push('Assessment slot does not match the draft.');
  if (!exactQuote(draft.text, assessment.relevanceEvidence) ||
      normalize(assessment.relevanceEvidence) === normalize(input.userPrompt)) {
    issues.push('relevanceEvidence must be an exact substring of this draft, not copied from userPrompt or merely the topic label.');
  }
  if (!exactQuote(draft.text, assessment.draftQuote)) issues.push('draftQuote is not an exact substring of this draft.');
  const source = input.references.find(item => item.id === assessment.sourceId);
  if (!source || !exactQuote(source.text, assessment.sourceQuote)) issues.push('sourceId/sourceQuote must identify an exact owner-reference quotation.');
  if (assessment.peerSlot === null) {
    if (assessment.peerQuote !== '') issues.push('peerQuote must be empty when no peer-copy finding is asserted.');
  } else {
    const peer = [...input.drafts, ...input.peerDrafts].find(item => item.slot === assessment.peerSlot && item.slot !== draft.slot);
    if (assessment.original) issues.push('A peer-copy finding requires original=false.');
    if (!peer || !exactQuote(peer.text, assessment.peerQuote)) issues.push('peerSlot/peerQuote must quote another provided batch draft exactly.');
  }
  return issues;
}

function states(input: EvidenceInput, items: IndependentAssessment[], slots = input.drafts.map(draft => draft.slot)) {
  const unexpected = items.some(item => !slots.includes(item.slot));
  return new Map(slots.map(slot => {
    const draft = input.drafts.find(item => item.slot === slot)!;
    const matches = items.filter(item => item.slot === slot);
    const assessment = matches.length === 1 ? matches[0] : undefined;
    const issues = evidenceIssues(draft, assessment, input);
    if (unexpected) issues.push('Audit returned a row outside the requested target slots.');
    return [slot, { assessment, issues }] as const;
  }));
}

export const evidenceRepairInstruction = `Perbaiki HANYA bukti kutipan/ID pada repairSlots, jangan menulis ulang teks draf.
Input drafts, peerDrafts, references, dan userPrompt tetap sama. Return items hanya untuk repairSlots.
Untuk setiap penilaian awal yang unik, pertahankan relevant/styleFits/coherent/original/punctuationValid dan reason persis seperti previousAssessments.
relevanceEvidence WAJIB disalin sebagai substring persis dari drafts[].text pada slot yang sama. JANGAN menyalin dari userPrompt.
Jangan mengubah kapital, ejaan, tanda baca, atau baris baru pada kutipan. Pilih potongan yang benar-benar tertulis.
draftQuote juga dari draf, sourceId/sourceQuote dari references asli, peerSlot/peerQuote hanya untuk temuan penyalinan terhadap draf lain.
Jika original=true atau tidak ada temuan penyalinan peer, peerSlot=null dan peerQuote="".
Jika penilaian awal hilang, lengkapi penilaian slot itu dari teks asli tanpa mengubah teksnya.`;

/** One metadata-only retry; all five judgments on an existing assessment are immutable. */
export async function repairIndependentEvidence(input: EvidenceInput, initial: IndependentAssessment[], repair: (payload:
  EvidenceInput & { repairSlots: number[]; previousAssessments: IndependentAssessment[]; evidenceIssues: { slot: number; issues: string[] }[] }
) => Promise<IndependentAssessment[]>) {
  const first = states(input, initial);
  const issues = [...first].filter(([, state]) => state.issues.length).map(([slot, state]) => ({ slot, issues: state.issues }));
  const history: EvidenceAttempt[] = [{ kind: 'initial', items: structuredClone(initial), issues }];
  if (!issues.length) return { states: first, history };
  const repairSlots = issues.map(item => item.slot);
  const corrected = await repair({ ...input, repairSlots, previousAssessments: structuredClone(initial), evidenceIssues: issues });
  const correctedStates = states(input, corrected, repairSlots);
  const effectiveItems = corrected.map(item => {
    const previous = first.get(item.slot)?.assessment;
    return previous ? { ...item, relevant: previous.relevant, styleFits: previous.styleFits,
      coherent: previous.coherent, original: previous.original, punctuationValid: previous.punctuationValid, reason: previous.reason } : item;
  });
  const effective = states(input, effectiveItems, repairSlots);
  const result = new Map(first);
  for (const slot of repairSlots) {
    const state = effective.get(slot)!;
    if (initial.filter(item => item.slot === slot).length > 1) {
      result.set(slot, { assessment: undefined,
        issues: ['The initial assessment was duplicated; a metadata-only retry cannot replace conflicting substantive judgments.'] });
      continue;
    }
    // Extra/duplicate repaired rows remain a failed proof; never choose the best one.
    if (correctedStates.get(slot)!.issues.some(issue => issue.includes('outside') || issue.includes('missing or duplicated'))) {
      result.set(slot, { ...state, issues: [...new Set([...state.issues, ...correctedStates.get(slot)!.issues])] });
      continue;
    }
    result.set(slot, state);
  }
  history.push({ kind: 'evidence-repair', items: structuredClone(corrected),
    issues: [...result].filter(([, state]) => state.issues.length).map(([slot, state]) => ({ slot, issues: state.issues })) });
  return { states: result, history };
}
