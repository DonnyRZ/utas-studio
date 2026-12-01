import { length, normalize } from '../../domain/text';
import { POST_LIMIT } from '../../domain/types';
import { punctuationIssue } from '../../domain/draft-rules';

/** Platform limits and the owner's punctuation rule, without a writing formula. */
export function checkDraft(text: string | undefined) {
  if (!text || !normalize(text)) return 'Draf kosong atau slot tidak dikembalikan.';
  if (length(text) > POST_LIMIT) return 'Draf melebihi batas karakter postingan.';
  return punctuationIssue(text);
}
