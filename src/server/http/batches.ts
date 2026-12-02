import { z } from 'zod';
import { POST_LIMIT, TARGET } from '../../domain/types';
import { punctuationIssue } from '../../domain/draft-rules';
import { DEMO_EXPLANATION, DEMO_TOPIC } from '../../domain/demo';
import { FREE_WRITING, freeWritingVersion } from '../../domain/free-writing';
import { mode } from '../config';
import { getBatch, readBatch, saveDraft } from '../db/batches';
import { enqueue } from '../db/jobs';
import { Problem } from '../errors';
import { snapshotStyle } from '../db/style-libraries';
import { colonFailure, reviewColons, type ColonReview } from '../ai/colon-check';
import { body, id, text } from './validation';

export async function batchesRoute(request: Request, parts: string[], scopedLibraryId?: number) {
  const [rawId, action, rawSlot, replace] = parts;
  if (!rawId && request.method === 'POST') {
    const input = await body(request, z.object({ topic: text(1000), count: z.number().int().min(1).max(TARGET).default(TARGET), libraryId: z.number().int().positive().optional() }));
    if (scopedLibraryId !== undefined && input.libraryId !== undefined && input.libraryId !== scopedLibraryId) {
      throw new Problem(400, 'Gaya pada permintaan tidak cocok dengan pustaka yang dipilih.');
    }
    if (mode === 'demo' && input.topic !== DEMO_TOPIC) throw new Problem(400, DEMO_EXPLANATION);
    const libraryId = scopedLibraryId ?? input.libraryId;
    const styleContext = libraryId ? await snapshotStyle(libraryId) : undefined;
    return enqueue({ kind: 'generate', create: { topic: input.topic, count: input.count,
      version: styleContext?.version ?? freeWritingVersion, profiles: [styleContext?.name ?? FREE_WRITING], styleContext } });
  }
  const parsed = id.safeParse(rawId);
  if (!parsed.success) throw new Problem(404, 'Batch tidak ditemukan.');
  const batchId = parsed.data;
  if (!action && request.method === 'GET' && scopedLibraryId === undefined) return readBatch(batchId);
  const batch = await getBatch(batchId);
  if (scopedLibraryId !== undefined && batch.styleContext?.libraryId !== scopedLibraryId) {
    throw new Problem(404, 'Batch tidak ditemukan pada gaya ini.');
  }
  if (!action && request.method === 'GET') return readBatch(batchId);
  if (mode === 'demo' && batch.topic !== DEMO_TOPIC && request.method === 'POST') {
    throw new Problem(400, 'Batch ini berasal dari demo lama. Buat contoh demo baru dengan topik yang sudah ditentukan.');
  }
  if (action === 'complete' && request.method === 'POST' && parts.length === 2) {
    return enqueue({ kind: 'generate', batchId });
  }
  const slot = id.safeParse(rawSlot);
  if (action === 'drafts' && slot.success) {
    const draft = batch.drafts.find((item) => item.slot === slot.data);
    if (!draft) throw new Problem(404, 'Draf tidak ditemukan.');
    if (replace === 'replace' && request.method === 'POST' && parts.length === 4) {
      return enqueue({ kind: 'replace', batchId, slot: slot.data, input: { previousText: draft.text } });
    }
    if (parts.length === 3 && request.method === 'PATCH') {
      const input = await body(request, z.object({ text: text(POST_LIMIT), previous: text(POST_LIMIT) }));
      const issue = punctuationIssue(input.text);
      if (issue) throw new Problem(400, issue);
      if (input.previous !== draft.text) throw new Problem(409, 'Draf sudah berubah. Muat ulang sebelum mengeditnya.');
      let colonReview: ColonReview | undefined;
      if (mode === 'live' && input.text !== draft.text && input.text.includes(':')) {
        const verdicts = await reviewColons([{ slot: draft.slot, text: input.text }]);
        colonReview = verdicts.get(draft.slot);
        const colonIssue = colonFailure(input.text, colonReview);
        if (colonIssue) throw new Problem(400, colonIssue);
      }
      if (input.text !== draft.text || input.previous !== draft.text) {
        await saveDraft(batchId, { ...draft, text: input.text }, { edited: true, ...(colonReview ? { colon: colonReview } : {}) }, true, input.previous);
      }
      return readBatch(batchId);
    }
  }
  throw new Problem(404, 'Aksi draf tidak ditemukan.');
}
