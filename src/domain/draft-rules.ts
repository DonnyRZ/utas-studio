export const punctuationInstruction = 'Jangan gunakan titik koma (;) atau em dash (—) dalam teks utas. Titik dua (:) hanya boleh sebagai pemisah label pembicara dan gilirannya dalam dialog, termasuk petunjuk aksi, atau sebagai bagian penulisan waktu jam. Ucapan boleh berpetik atau tanpa petikan; nama, peran, benda yang dipersonifikasikan, atau emoji boleh menjadi label pembicara. Titik dua untuk judul, pengantar, daftar, rasio, atau URL tidak digunakan. Di luar dialog atau penulisan waktu, tulis secara bebas tanpa titik dua.';

const issue = 'Periksa titik koma atau em dash. Titik koma dan em dash tidak dipakai.';

/**
 * Only the owner's unconditional punctuation bans belong in this syntax check.
 * Colon usage requires meaning: generation and changed live edits use the
 * dedicated per-occurrence guard; independent evaluation checks punctuationValid.
 * Quotes, speaker names, turn counts and line layout impose no writing template.
 */
export function punctuationIssue(text: string) {
  return /[;—]/u.test(text) ? issue : '';
}
