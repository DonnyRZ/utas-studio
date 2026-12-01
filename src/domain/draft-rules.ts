export const punctuationInstruction = 'Jangan gunakan titik dua (:), titik koma (;), atau em dash (—) dalam teks utas.';

export function punctuationIssue(text: string) {
  return /[:;—]/u.test(text) ? 'Tulis ulang tanpa titik dua, titik koma, atau em dash.' : '';
}
