import { z } from 'zod';
import type { LibraryDetail } from '../../domain/types';
import { createLibrary, getLibrary, listLibraries } from '../db/style-libraries';
import { listExamples } from '../db/examples';
import { activeVersion } from '../db/versions';
import { latestJob, previewIsActive } from '../db/jobs';
import { Problem } from '../errors';
import { analyze, examplesRoute, saveBlueprint } from './studio';
import { body, id, text } from './validation';
import { batchesRoute } from './batches';

export async function readLibrary(libraryId: number): Promise<LibraryDetail> {
  const [library, examples, active, last] = await Promise.all([
    getLibrary(libraryId), listExamples(libraryId), activeVersion(libraryId), latestJob('analysis', libraryId),
  ]);
  const analysis = last && ['done', 'failed'].includes(last.status) && !await previewIsActive(last.id) ? last : null;
  return { library, examples, active, analysis };
}

export async function librariesRoute(request: Request, parts: string[]) {
  if (!parts.length) {
    if (request.method === 'GET') return listLibraries();
    if (request.method === 'POST') {
      const { name } = await body(request, z.object({ name: text(80) }));
      return readLibrary((await createLibrary(name)).id);
    }
  }
  const parsed = id.safeParse(parts[0]);
  if (!parsed.success) throw new Problem(404, 'Gaya tidak ditemukan.');
  const libraryId = parsed.data;
  await getLibrary(libraryId);
  if (parts[1] === 'batches') return batchesRoute(request, parts.slice(2), libraryId);
  if (parts.length === 1 && request.method === 'GET') return readLibrary(libraryId);
  if (parts[1] === 'examples' && parts.length <= 3) return examplesRoute(request, parts[2], libraryId);
  if (parts.length === 2 && request.method === 'POST') {
    if (parts[1] === 'analyze') return analyze(libraryId);
    if (parts[1] === 'blueprint') return saveBlueprint(request, libraryId);
  }
  throw new Problem(404, 'Aksi gaya tidak ditemukan.');
}
