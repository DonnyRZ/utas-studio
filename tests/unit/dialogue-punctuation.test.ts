import { describe, expect, it } from 'vitest';
import { punctuationIssue } from '../../src/domain/draft-rules';
import { checkDraft } from '../../src/server/ai/draft-check';
import { colonFailure, colonOccurrences, type ColonReview, type ColonKind } from '../../src/server/ai/colon-check';
const reviewed = (text: string, valid: boolean, kind:ColonKind='dialogue'): ColonReview => ({ slot: 1, valid, proofValid: true,
  reason: valid ? '' : 'Titik dua bukan giliran pembicara dalam dialog.', returnedSlots: [1],
  colons: colonOccurrences(text).map(item => ({ ...item, kind: valid ? kind : 'other', reason: 'Fungsi titik dua diperiksa terpisah.' })) });

describe('tanda baca tanpa tebakan format dialog', () => {
  it.each(['Pukul 05:06 aku berangkat.','Gerbang dibuka pukul 19:32:10.'])('mengizinkan waktu setelah setiap titik dua memiliki bukti jenis time %s',text=>{
    expect(punctuationIssue(text)).toBe('');expect(checkDraft(text)).toBe('');
    expect(colonFailure(text,reviewed(text,true,'time'))).toBe('');
    expect(colonFailure(text)).toBeTruthy();
  });
  it.each([
    'Prabeo : "dia mau bunuh saya!"\nMasyarakat : "Kami juga"',
    'Petugas: “Berkasnya kurang satu.”\nPelamar: “Yang kurang harapan saya.”',
    'aku: Halo.',
    "O'Neil: 'Sudah selesai?'\nDara: 'Belum.'",
    '*kenalan di dating apps*\n\n👦: kamu suka makanan Jepang?\n👩: aku suka banget!\n👦: sama dong\n👩: *unmatch*',
    '👩🏽‍💻: “Sudah saya kirim.”\n🧑🏻‍💼: Belum masuk.',
    '🇮🇩: Halo\n🇯🇵: Hai',
    'Hari ini di kantor.\n\nRekan kerja: "Aku cuma mau bilang\nberkasnya sudah selesai."\n\nAkhirnya bisa pulang.',
    'Rani: “\nAku sudah pulang.\n”',
    'Rani: ‘Sudah kubaca.’',
    'Penjual: "Bahannya adem."\nPenonton: "Harganya berapa?"\nPenjual: "Sekian."\nPenonton: *menghilang sebelum bilang makasih*',
    'Setiap siaran selalu ada yang mampir.\nPenonton: “Harganya berapa?”\nAku baru sempat menjawab.\nPenonton: *hilang*',
    'Penjual: Bahannya adem.\nPenonton: Harganya berapa?\nPenjual: *mencari orangnya yang sudah pergi*',
    'Penjual: Bahannya adem.\nPenonton: Harganya berapa?\nPenjual: **mencari orangnya yang sudah pergi**',
    'Orang pertama: *menunggu*\nOrang kedua: Aku sudah sampai.',
    'Rani: *diam*',
    'Rani: Halo.\nDara: *melambaikan tangan*',
    'Koki: Bisa.\nPelanggan: Kak, bisa...?',
    'Koki: Siap...\nWajan: Lah...',
    'Rani: Halo. Dara: Hai.',
    'Rani:\nAku sudah pulang.',
  ])('tidak menambah syarat petikan, jumlah giliran, nama, atau baris %s', text => {
    expect(punctuationIssue(text)).toBe('');
    expect(checkDraft(text)).toBe('');
    expect(colonFailure(text, reviewed(text, true))).toBe('');
  });

  it.each([
    'Rencana hari ini: masak.',
    'Agenda: rapat\nHasil: selesai',
    'Catatan pelamar: "Seratus lamaran belum dibalas."',
    'Tips:\n- Jangan terlambat',
    'Lihat https://contoh.test sekarang.',
    ': Halo.',
    'Nama:',
  ])('memerlukan penilaian makna untuk menolak judul, URL, atau titik dua tanpa fungsi yang diizinkan %s', text => {
    // Passing deterministic syntax does not establish that a colon is dialogue.
    expect(punctuationIssue(text)).toBe('');
    expect(checkDraft(text)).toBe('');
    expect(colonFailure(text, reviewed(text, false))).toBeTruthy();
    expect(colonFailure(text)).toBeTruthy();
  });

  it.each([';', '—'])('tetap menolak %s termasuk di dalam dialog', mark => {
    expect(punctuationIssue(`Rani: "Aku${mark} pulang."`)).toBeTruthy();
    expect(punctuationIssue(`Aku${mark} pulang.`)).toBeTruthy();
  });

  it('tidak menambah rumus untuk prosa atau tanda baca lain', () => {
    expect(punctuationIssue('Pulang-pergi ke pasar, kok bahan habis lagi? 😭\n\nAku menyerah…')).toBe('');
  });

  it('tetap membatasi draf pada 500 karakter dan menolak teks kosong', () => {
    const text='A: '+ 'a'.repeat(497);
    expect(checkDraft(text)).toBe('');
    expect(checkDraft(text+'a')).toMatch(/batas karakter/);
    expect(checkDraft('  ')).toMatch(/kosong/);
  });
});
