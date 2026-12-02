import { z } from 'zod';
import type { Studio } from '../../domain/types';
import { mode } from '../config';
import { defaultStyles } from '../ai/defaults';
import { history } from '../db/batches';
import { listExamples, saveExamples, updateExample } from '../db/examples';
import { enqueue, getJob, latestJob, previewIsActive } from '../db/jobs';
import { activate, activeVersion } from '../db/versions';
import { listLibraries } from '../db/style-libraries';
import { Problem } from '../errors';
import { body, id, revision, text } from './validation';

export async function readStudio(): Promise<Studio> {
  const [examples, active, batches, running, lastAnalysis, libraries] = await Promise.all([
    listExamples(), activeVersion(), history(), latestJob('running'), latestJob('analysis'), listLibraries(),
  ]);
  const analysis = lastAnalysis && ['done', 'failed'].includes(lastAnalysis.status) &&
    !await previewIsActive(lastAnalysis.id) ? lastAnalysis : null;
  return { mode, examples, active, styles: active ?? defaultStyles, history: batches, running, analysis, libraries };
}

export async function examplesRoute(request: Request, rawId?: string, libraryId?: number) {
  if (request.method === 'POST' && !rawId) {
    const { items } = await body(request, z.object({ items: z.array(text(2000)).min(1).max(200) }));
    return { ...await saveExamples(items, libraryId), examples: await listExamples(libraryId) };
  }
  const parsed = id.safeParse(rawId);
  if (parsed.success && (request.method === 'PATCH' || request.method === 'DELETE')) {
    const input: { revision: number; text?: string } = request.method === 'PATCH'
      ? await body(request, z.object({ revision, text: text(2000) }))
      : await body(request, z.object({ revision }));
    await updateExample(parsed.data, input.revision, input.text, libraryId);
    return { examples: await listExamples(libraryId) };
  }
  throw new Problem(404, 'Aksi contoh tidak ditemukan.');
}

export async function analyze(libraryId?: number) {
  const examples = await listExamples(libraryId);
  if (examples.length < 2) throw new Problem(400, 'Simpan setidaknya dua contoh untuk menganalisis gaya.');
  return enqueue({ kind: 'analyze', libraryId, input: { examples } });
}

export async function saveBlueprint(request: Request, libraryId?: number) {
  const input = await body(request, z.object({ jobId: z.uuid(),
    profiles: z.array(z.object({ name: text(80), instructions: z.array(text(600)).min(1) })).min(1).max(5) }));
  const job = await getJob(input.jobId);
  const latest = await latestJob('analysis', libraryId);
  if (job.kind !== 'analyze' || job.status !== 'done' || !job.result || latest?.id !== job.id ||
      (job.libraryId ?? null) !== (libraryId ?? null)) {
    throw new Problem(409, 'Pratinjau sudah berubah. Buka pratinjau terbaru.');
  }
  return activate(job.id, job.result, input.profiles, libraryId);
}
