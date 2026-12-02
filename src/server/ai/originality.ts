import { TARGET, type Draft } from '../../domain/types';
import { normalize, exactQuote } from '../../domain/text';
import { mode } from '../config';
import { pool } from '../db/client';
import { Problem } from '../errors';
import { cacheEmbeddings, nearestMatches } from './embeddings';
import { ask } from './openai';
import { novelty } from './prompts/drafts';
import { noveltyComparisonSchema, noveltySchema, type NoveltyComparison, type NoveltyReview } from './schemas';

export async function loadCorpus() {
  const { rows } = await pool.query<{ text: string }>(`SELECT drafts.text FROM drafts JOIN batches ON batches.id=drafts.batch_id WHERE batches.mode=$1
    UNION SELECT draft_archive.text FROM draft_archive JOIN batches ON batches.id=draft_archive.batch_id WHERE batches.mode=$1`, [mode]);
  return rows.map(({ text }) => text);
}

export function duplicatesText(text: string, corpus: string[]) {
  const key = normalize(text);
  return corpus.some((ref) => normalize(ref) === key);
}

type Peer = Pick<Draft, 'slot' | 'text'>;
type Reference = { id: number; text: string };
type GroundedComparison = NoveltyComparison & { referenceText: string };
export type NoveltyVerdict = {
  repeats: boolean; reason: string; proofValid: boolean; rejection: 'invalid-proof' | 'copy' | null;
  reviews: NoveltyReview[]; returnedSlots: number[]; unexpectedReviews: NoveltyReview[];
  evidence: { batch: GroundedComparison | null; nearest: GroundedComparison | null };
};

function groundComparison(text: string, value: NoveltyComparison | null, references: Reference[]) {
  if (!references.length) return value === null ? { evidence: null, error: '' }
    : { evidence: null, error: 'Penilaian memakai kelompok pembanding yang tidak tersedia.' };
  const parsed = noveltyComparisonSchema.safeParse(value);
  if (!parsed.success) return { evidence: null, error: 'Bukti perbandingan orisinalitas belum lengkap.' };
  const comparison = parsed.data;
  const reference = references.find(item => item.id === comparison.referenceId);
  if (!reference) return { evidence: null, error: 'Identitas pembanding orisinalitas tidak sesuai dengan kelompoknya.' };
  if (![comparison.reason, comparison.candidateQuote, comparison.referenceQuote].every(value => value.isWellFormed())) {
    return { evidence: null, error: 'Kutipan dan alasan perbandingan harus berupa teks Unicode yang utuh.' };
  }
  if (!comparison.reason.trim()) return { evidence: null, error: 'Alasan perbandingan orisinalitas belum lengkap.' };
  const candidateQuote = exactQuote(text, comparison.candidateQuote);
  const referenceQuote = exactQuote(reference.text, comparison.referenceQuote);
  if (!candidateQuote || !referenceQuote || !candidateQuote.isWellFormed() || !referenceQuote.isWellFormed()) {
    return { evidence: null, error: 'Bukti kutipan perbandingan orisinalitas belum sesuai dengan teks asli.' };
  }
  return { evidence: { ...comparison, candidateQuote, referenceQuote, referenceText: reference.text }, error: '' };
}

export async function findNovelty(candidates: Draft[], corpus: string[], userPrompt: string, accepted: Peer[] = []): Promise<Map<number, NoveltyVerdict>> {
  if (mode === 'demo' || !candidates.length) return new Map();
  const batchDrafts = [...accepted, ...candidates].map(({ slot, text }) => ({ slot, text }));
  if (batchDrafts.length > TARGET || new Set(batchDrafts.map(item => item.slot)).size !== batchDrafts.length ||
      batchDrafts.some(item => !Number.isInteger(item.slot) || item.slot < 1 || item.slot > TARGET)) {
    throw new Problem(502, 'Konteks pembanding batch tidak valid. Draf yang sudah lolos tetap tersimpan.');
  }
  const texts = candidates.map(({ text }) => text);
  await cacheEmbeddings([...corpus, ...texts]);
  const comparisons = await Promise.all(candidates.map(async ({ slot, text }, index) => ({
    slot, text, nearest: (await nearestMatches(text, [...corpus, ...texts.slice(0, index)]))
      .map((text, index) => ({ id: index + 1, text })),
  })));
  const inputs = comparisons.filter((item) => item.nearest.length || batchDrafts.some(peer => peer.slot !== item.slot));
  if (!inputs.length) return new Map();
  const { items } = await ask('check_novelty', novelty, { userPrompt, comparisons: inputs, batchDrafts }, noveltySchema, 'medium');
  const unexpectedReviews = items.filter(item => !inputs.some(target => target.slot === item.slot));
  return new Map(inputs.map(({ slot, text, nearest }) => {
    const matches = items.filter(item => item.slot === slot);
    const metadata = { reviews: matches, returnedSlots: items.map(item => item.slot), unexpectedReviews };
    if (unexpectedReviews.length || matches.length !== 1) return [slot, {
      ...metadata, repeats: true, reason: 'Penilaian orisinalitas belum lengkap atau ambigu.',
      proofValid: false, rejection: 'invalid-proof', evidence: { batch: null, nearest: null },
    } satisfies NoveltyVerdict] as const;
    const batch = groundComparison(text, matches[0].batch,
      batchDrafts.filter(peer => peer.slot !== slot).map(peer => ({ id: peer.slot, text: peer.text })));
    const historical = groundComparison(text, matches[0].nearest, nearest);
    const issue = batch.error || historical.error;
    const copying = [batch.evidence, historical.evidence].filter(item => item?.repeats);
    return [slot, { ...metadata, repeats: !!issue || copying.length > 0,
      reason: issue || (copying.length ? copying.map(item => item!.reason).join('\n')
        : [batch.evidence, historical.evidence].flatMap(item => item ? [item.reason] : []).join('\n')),
      proofValid: !issue, rejection: issue ? 'invalid-proof' : copying.length ? 'copy' : null,
      evidence: { batch: batch.evidence, nearest: historical.evidence },
    } satisfies NoveltyVerdict] as const;
  }));
}
