import type { Draft } from '../../domain/types';
import { exactQuote, normalize } from '../../domain/text';
import { mode } from '../config';
import { ask } from './openai';
import { relevance } from './prompts/drafts';
import { relevanceSchema } from './schemas';

export type Relevance = { slot: number; relevant: boolean; evidence: string; reason: string };

export function relevanceFailure(text: string, verdict?: Relevance, topic?: string) {
  if (!verdict || !verdict.relevant) return verdict?.reason || 'Penilaian relevansi isi belum lengkap.';
  const quote = exactQuote(text, verdict.evidence);
  if (!quote) return 'Bukti relevansi harus merupakan kutipan persis dari isi draf.';
  if (topic && normalize(quote) === normalize(topic)) return 'Kutipan hanya mengulang label topik, bukan bukti keterkaitan isi.';
  return '';
}

export async function gradeRelevance(userPrompt: string, drafts: Draft[]) {
  if (mode === 'demo' || !drafts.length) return new Map<number, Relevance>();
  // No style references, planned structures, or prior assessments reach the reviewer.
  const input = (values: Draft[]) => ({ userPrompt, drafts: values.map(({ slot, text }) => ({ slot, text })) });
  let { items } = await ask('grade_relevance', relevance, input(drafts), relevanceSchema, 'medium');
  const missingProof = drafts.filter(draft => {
    const grades = items.filter(item => item.slot === draft.slot);
    return grades.length !== 1 || (grades[0].relevant && relevanceFailure(draft.text, grades[0], userPrompt));
  });
  if (missingProof.length) {
    const repaired = await ask('repair_relevance_evidence', relevance + ' Periksa ulang slot ini: kutipan sebelumnya tidak valid. Salin satu potongan berurutan persis, atau tolak jika hubungan isinya tidak terbukti.', input(missingProof), relevanceSchema, 'medium');
    const affected = new Set(missingProof.map(draft => draft.slot));
    items = [...items.filter(item => !affected.has(item.slot)), ...repaired.items.filter(item => affected.has(item.slot))];
  }
  return new Map(drafts.flatMap(draft => {
    const grades = items.filter(item => item.slot === draft.slot);
    return grades.length === 1 ? [[draft.slot, { ...grades[0],
      evidence: exactQuote(draft.text, grades[0].evidence) ?? grades[0].evidence,
      proofRetried: missingProof.some(item => item.slot === draft.slot),
    }] as const] : [];
  }));
}
