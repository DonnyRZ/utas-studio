import type { Batch } from './types';

/** Style mutations must never reach a legacy endpoint that ignores the style. */
export function batchMutationPath(batch: Batch) {
  const libraryId = batch.styleLibraryId ?? batch.styleContext?.libraryId;
  if (Number.isSafeInteger(libraryId) && libraryId! > 0) return `styles/${libraryId}/batches/${batch.id}`;
  if (batch.styleContext || libraryId != null ||
      batch.styleLibraryId === undefined && batch.versionId > 0) {
    throw new Error('Informasi gaya batch ini belum tersedia. Muat ulang aplikasi sebelum mencoba lagi.');
  }
  return `batches/${batch.id}`;
}

/** A rolled-back server may omit metadata when the browser polls an existing batch. */
export function retainBatchScope(updated: Batch, previous: Batch | null) {
  if (updated.styleLibraryId !== undefined || updated.styleContext?.libraryId || previous?.id !== updated.id) return updated;
  const libraryId = previous.styleLibraryId ?? previous.styleContext?.libraryId;
  return libraryId ? { ...updated, styleLibraryId: libraryId } : updated;
}
