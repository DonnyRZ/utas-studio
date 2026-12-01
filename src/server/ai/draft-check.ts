import { length, normalize } from '../../domain/text';
import { POST_LIMIT } from '../../domain/types';

/** Storage/platform validity only. No creative or style rubric is applied here. */
export function checkDraft(text: string | undefined) {
  if (!text || !normalize(text)) return 'Draf kosong atau slot tidak dikembalikan.';
  if (length(text) > POST_LIMIT) return 'Draf melebihi batas karakter postingan.';
  return '';
}
