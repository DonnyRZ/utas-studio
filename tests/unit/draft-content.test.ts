import { describe, expect, it } from 'vitest';
import { relevanceFailure } from '../../src/server/ai/content-check';
import { colonFailure, colonOccurrences } from '../../src/server/ai/colon-check';
import { demoCandidates } from '../../src/server/ai/demo';
import { checkDraft } from '../../src/server/ai/draft-check';

describe('relevansi tanpa rumus penulisan',()=>{
  for(const [topic,text] of [
    ['cari kerja susah','Hari pertama belajar cari kerja susah. Langkah pertama cari ide. Langkah kedua cari camilan.'],
    ['One Piece mau tamat','Akhirnya nyoba One Piece mau tamat. Uang bisa dicari. Struk ongkir entah ke mana.'],
    ['koki','Catatan kecil soal koki. Kalender penuh, tapi selalu ada satu slot kosong buat panik.'],
  ])it('menolak topik tempelan: '+topic,()=>{
    expect(relevanceFailure(text,{slot:1,relevant:false,evidence:'',reason:'Isi tak berkaitan.'},topic)).toBeTruthy();
    expect(relevanceFailure(text,{slot:1,relevant:true,evidence:topic,reason:'Label saja.'},topic)).toMatch(/label topik/);
  });
  it('memeriksa bukti persis tanpa menetapkan bentuk tulisan',()=>{
    const text='HRD tolong normalisasi balikin berkas lamaran setelah interview offline. Kami jobseeker, modalnya terbatas 😭';
    const grade={slot:1,relevant:true,evidence:'balikin berkas lamaran setelah interview offline',reason:'Biaya pelamar kerja.'};
    expect(relevanceFailure(text,grade,'cari kerja susah')).toBe('');
    expect(relevanceFailure(text,{...grade,evidence:'"'+grade.evidence+'"'},'cari kerja susah')).toBe('');
    expect(relevanceFailure(text,{...grade,evidence:'kutipan buatan'},'cari kerja susah')).toMatch(/kutipan persis/);
  });
  it('menerima keluhan, pertanyaan, daftar, dan emoji tanpa rubrik gaya',()=>{
    for(const text of [
      'HRD tolong kembalikan berkas lamaran. Ongkos mencetaknya berat 😭😭😭😭',
      'Kenapa lowongan pemula meminta pengalaman tiga tahun?',
      'Sebelum membuka dapur\n- cek bahan\n- siapkan pesanan',
      'Aku belum siap berpisah dengan perjalanan panjang Luffy.',
    ])expect(checkDraft(text)).toBe('');
    expect(checkDraft('')).toBeTruthy();
    expect(checkDraft('a'.repeat(501))).toBeTruthy();
  });
  it.each(['Dapur sibuk; pesanan datang.', 'Koki siap—kompor belum.'])(
    'menolak tanda baca yang dilarang pemilik pada %s', text => {
      expect(checkDraft(text)).toMatch(/titik koma atau em dash/);
    });
  it('tetap menolak titik dua pada judul melalui pemeriksaan makna terpisah',()=>{
    const text='Rencana hari ini: masak.';
    expect(checkDraft(text)).toBe('');
    expect(colonFailure(text,{slot:1,valid:false,proofValid:true,reason:'Label adalah judul, bukan pembicara.',returnedSlots:[1],
      colons:colonOccurrences(text).map(item=>({...item,kind: 'other' as const,reason:'Label adalah judul.'}))})).toMatch(/judul/);
  });
  it('tetap menerima tanda baca lain tanpa menetapkan rumus tulisan', () => {
    expect(checkDraft('Pulang-pergi ke pasar, kok bahan habis lagi? 😭')).toBe('');
  });
});

it('demo tidak menempelkan input bebas pada contoh tetap',()=>{
  const items=Array.from({length:25},(_,i)=>demoCandidates(i+1,1,0)[0]);
  expect(new Set(items.map(item=>item.text)).size).toBe(25);
  for (const item of demoCandidates(1, 1, 0)) expect(checkDraft(item.text)).toBe('');
});
