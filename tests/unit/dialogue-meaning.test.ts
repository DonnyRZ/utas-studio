import { expect, it } from 'vitest';
import { relevanceFailure } from '../../src/server/ai/content-check';
import { relevanceSchema } from '../../src/server/ai/schemas';
import { colonFailure, colonOccurrences, type ColonReview } from '../../src/server/ai/colon-check';
const grade={slot:1,relevant:true,evidence:'Seratus lamaran belum dibalas.',reason:'Pengalaman pelamar.'};
const review=(text:string,valid:boolean):ColonReview=>({slot:1,valid,proofValid:true,returnedSlots:[1],
  reason:valid?'':'Label adalah judul.',colons:colonOccurrences(text).map(item=>({...item,kind: valid ? 'dialogue' : 'other',reason:'Fungsi kolon dinilai.'}))});
it('memisahkan validitas dialog dari relevansi isi tanpa mempercayai boolean campuran lama',()=>{
  const text='Catatan pelamar: "Seratus lamaran belum dibalas."';
  const verdict={...grade,dialogueColonsValid:true};
  expect(relevanceFailure(text,verdict,'cari kerja susah')).toBe('');
  expect(colonFailure(text,review(text,false))).toBe('Label adalah judul.');
  expect(relevanceSchema.parse({items:[verdict]}).items[0]).not.toHaveProperty('dialogueColonsValid');
});
it('menerima bukti dialog lengkap dan gagal tertutup tanpa penilaian terpisah',()=>{
  const text='Pelamar: "Seratus lamaran belum dibalas."';
  expect(colonFailure(text,review(text,true))).toBe('');
  expect(colonFailure(text)).not.toBe('');
  expect(colonFailure('Seratus lamaran belum dibalas.')).toBe('');
});
