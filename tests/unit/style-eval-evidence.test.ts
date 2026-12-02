import { expect, it, vi } from 'vitest';
import { evidenceIssues, repairIndependentEvidence, type EvidenceInput,
  type IndependentAssessment } from '../../scripts/eval-style/evidence';

const input: EvidenceInput = { userPrompt: 'Susah jualan online di TikTok.',
  drafts: [{ slot: 2, text: 'Live berjam-jam, komentar rame. Keranjang? Masih sunyi.' }],
  references: [{ id: 10, text: 'desember baru sejam aja gue udah overwhelmed anjing' }],
  peerDrafts: [{ slot: 3, text: 'Gue live lama. Keranjang? Masih sunyi.' }],
};
const good: IndependentAssessment = { slot: 2, relevant: true, styleFits: true, coherent: true, original: true, punctuationValid: true,
  reason: 'Keluhan kasual yang sesuai.', relevanceEvidence: 'komentar rame. Keranjang? Masih sunyi.',
  draftQuote: 'Live berjam-jam', sourceId: 10, sourceQuote: 'gue udah overwhelmed anjing', peerSlot: null, peerQuote: '' };

it('rejects capitalized/rephrased evidence and prompt text without rejecting the underlying draft', () => {
  const original = structuredClone(good);
  expect(evidenceIssues(input.drafts[0], good, input)).toEqual([]);
  expect(evidenceIssues(input.drafts[0], { ...good, relevanceEvidence: 'Komentar rame. Keranjang? Masih sunyi.' }, input)).toHaveLength(1);
  expect(evidenceIssues(input.drafts[0], { ...good, relevanceEvidence: input.userPrompt }, input)).toHaveLength(1);
  expect(good).toEqual(original);
});
it('retries proof with identical raw text, sources and peers, retaining the first failed assessment', async () => {
  const bad = { ...good, relevanceEvidence: 'Komentar rame. Keranjang? Masih sunyi.' };
  const retry = vi.fn(async payload => {
    expect(payload.drafts).toEqual(input.drafts);
    expect(payload.references).toEqual(input.references);
    expect(payload.peerDrafts).toEqual(input.peerDrafts);
    expect(payload.repairSlots).toEqual([2]);
    return [good];
  });
  const repaired = await repairIndependentEvidence(input, [bad], retry);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(repaired.states.get(2)?.issues).toEqual([]);
  expect(repaired.history[0].items[0].relevanceEvidence).toBe(bad.relevanceEvidence);
  expect(repaired.history[1].items[0].relevanceEvidence).toBe(good.relevanceEvidence);
  expect(input.drafts[0].text).toBe('Live berjam-jam, komentar rame. Keranjang? Masih sunyi.');
});
it('cannot turn a real coherence failure into a pass through an evidence-only retry', async () => {
  const bad = { ...good, coherent: false, reason: 'Penutup tidak masuk akal.', sourceId: 999 };
  const repaired = await repairIndependentEvidence(input, [bad], async () => [good]);
  expect(repaired.states.get(2)?.issues).toEqual([]);
  expect(repaired.states.get(2)?.assessment).toEqual({ ...bad, sourceId: good.sourceId });
  expect(repaired.history[0].items).toEqual([bad]);
  expect(repaired.history[1].items).toEqual([good]);
});
it('fails closed after one unsuccessful metadata repair', async () => {
  const bad = { ...good, sourceQuote: 'bukti buatan', relevanceEvidence: input.userPrompt };
  const retry = vi.fn(async () => [bad]);
  const repaired = await repairIndependentEvidence(input, [bad], retry);
  expect(retry).toHaveBeenCalledTimes(1);
  expect(repaired.states.get(2)?.issues).toHaveLength(2);
  expect(repaired.states.get(2)?.assessment).toEqual(bad);
  expect(repaired.history[0].items).toEqual([bad]);
});
it('preserves a semantic punctuation failure when only evidence is repaired', async () => {
  const bad = { ...good, punctuationValid: false, reason: 'Titik dua adalah judul, bukan penutur dialog.', sourceId: 999 };
  const repaired = await repairIndependentEvidence(input, [bad], async () => [good]);
  expect(repaired.states.get(2)?.issues).toEqual([]);
  expect(repaired.states.get(2)?.assessment).toEqual({ ...bad, sourceId: good.sourceId });
  expect(repaired.history[0].items).toEqual([bad]);
  expect(repaired.history[1].items).toEqual([good]);
});
it('validates a peer-copy quote against another provided draft, never against userPrompt or itself', () => {
  const duplicate = { ...good, original: false, peerSlot: 3, peerQuote: 'Keranjang? Masih sunyi.' };
  expect(evidenceIssues(input.drafts[0], duplicate, input)).toEqual([]);
  expect(evidenceIssues(input.drafts[0], { ...duplicate, peerSlot: 2 }, input)).toContain('peerSlot/peerQuote must quote another provided batch draft exactly.');
  expect(evidenceIssues(input.drafts[0], { ...duplicate, peerQuote: input.userPrompt }, input)).toHaveLength(1);
  expect(evidenceIssues(input.drafts[0], { ...duplicate, original: true }, input)).toContain('A peer-copy finding requires original=false.');
});
it('does not silently pick one duplicate or accept output for a non-target peer slot', async () => {
  const repaired = await repairIndependentEvidence(input, [good, good], async () => [{ ...good, slot: 3 }]);
  expect(repaired.states.get(2)?.issues.length).toBeGreaterThan(0);
});
it('cannot discard an original negative judgment when initial assessment rows conflict', async () => {
  const repaired = await repairIndependentEvidence(input, [good, { ...good, coherent: false, reason: 'Tidak koheren.' }], async () => [good]);
  expect(repaired.states.get(2)?.assessment).toBeUndefined();
  expect(repaired.states.get(2)?.issues.join(' ')).toContain('conflicting substantive judgments');
});
