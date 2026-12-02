import { beforeEach, expect, it, vi } from 'vitest';
import type { StyleContext } from '../../src/domain/types';
const ask = vi.hoisted(() => vi.fn());
vi.mock('../../src/server/config', () => ({ mode: 'live' }));
vi.mock('../../src/server/ai/openai', () => ({ ask }));
import { prepareStyle, gradeStyle, styleFailure, styleWriterContext } from '../../src/server/ai/style-transfer';
import { styleFitSchema } from '../../src/server/ai/schemas';
const quality = { coherent: true, original: true, peerSlot: null, peerQuote: '' };
const style: StyleContext = { libraryId: 1, name: 'Contoh', version: { id: 1, blueprint: { profiles: [], checks: [], sourceCount: 2,
  sources: [{id:1,revision:1,text:'Rapat selesai. Tugasnya belum punya pemilik.'},{id:2,revision:1,text:'Sambil cari kerja, malah hafal formulir lamaran.'}],
} } };
beforeEach(() => { ask.mockReset(); });
it('free writing tidak memanggil pemilih atau membawa referensi', async () => {
  expect(await prepareStyle('koki',null)).toBeUndefined(); expect(ask).not.toHaveBeenCalled();
});
it('pustaka kecil memakai sumber asli lintas topik tanpa aturan format tambahan', async () => {
  const selected = await prepareStyle('jualan online', style);
  expect(selected?.selectedExamples).toEqual(style.version.blueprint.sources);
  expect(ask).not.toHaveBeenCalled();
  expect(styleWriterContext(selected!)).toEqual(expect.objectContaining({examples:style.version.blueprint.sources}));
});
it('menolak pilihan contoh yang tidak berasal dari snapshot', async () => {
  await expect(prepareStyle('koki',{...style,selectedExamples:[{id:1,revision:2,text:'Diubah'}]})).rejects.toMatchObject({status:422});
});
it('pemilihan pustaka besar harus memakai ID tersedia yang unik', async () => {
  const large={...style,version:{...style.version,blueprint:{...style.version.blueprint,sources:Array.from({length:10},(_,i)=>({id:i+1,revision:1,text:'Sumber '+i}))}}};
  ask.mockResolvedValueOnce({ids:[1,2,3,99]});
  await expect(prepareStyle('koki',large)).rejects.toMatchObject({status:502});
  ask.mockResolvedValueOnce({ids:[2,4,6,8]});
  expect((await prepareStyle('koki',large))?.selectedExamples?.map(item=>item.id)).toEqual([2,4,6,8]);
  expect(ask.mock.calls.map(call=>call[4])).toEqual(['medium','medium']);
});
it('kecocokan gaya membutuhkan bukti persis pada draf dan sumber', () => {
  const verdict={...quality,slot:1,fits:true,reason:'Suara percakapan',sourceId:1,sourceQuote:'Tugasnya belum punya pemilik.',draftQuote:'kompor belum panas'};
  expect(styleFailure('Pesanan datang, kompor belum panas.',verdict,style)).toBe('');
  expect(styleFailure('Pesanan datang.',verdict,style)).toMatch(/kutipan/);
  expect(styleFailure('kompor belum panas',{...verdict,sourceId:99},style)).toMatch(/kutipan/);
  expect(styleFailure('kompor belum panas',verdict,{...style,selectedExamples:[style.version.blueprint.sources![1]]})).toBe('');
});
it('penilai melihat seluruh variasi pustaka, bukan hanya pilihan contoh untuk penulis', async () => {
  const selected={...style,selectedExamples:[style.version.blueprint.sources![0]]};
  const item={...quality,slot:1,fits:true,reason:'Suara percakapan',sourceId:2,
    sourceQuote:'Sambil cari kerja',draftQuote:'Pesanan berubah lagi.'};
  ask.mockResolvedValue({items:[item]});
  const grades=await gradeStyle('koki',[{slot:1,text:'Pesanan berubah lagi.',angle:'',device:'',profile:'Contoh'}],selected);
  expect(ask.mock.calls[0][2].references).toEqual(style.version.blueprint.sources);
  expect(styleWriterContext(selected).examples).toEqual(selected.selectedExamples);
  expect(styleFailure('Pesanan berubah lagi.',grades.get(1),selected)).toBe('');
  expect(styleFailure('Pesanan berubah lagi.',{...item,fits:false,reason:'Perbandingan tidak dapat dipahami.'},selected)).toBe('Perbandingan tidak dapat dipahami.');
});
it('penilai tidak menerima dua jawaban untuk satu slot', async () => {
  const item={...quality,slot:1,fits:true,reason:'cocok',sourceId:1,sourceQuote:'Rapat selesai.',draftQuote:'Pesanan datang.'};
  ask.mockResolvedValue({items:[item,item]});
  const grades=await gradeStyle('koki',[{slot:1,text:'Pesanan datang.',angle:'',device:'',profile:'Contoh'}],style);
  expect(grades.size).toBe(0);
  expect(styleFailure('Pesanan datang.',grades.get(1),style)).toMatch(/belum lengkap/);
});

it('kejelasan dan orisinalitas tetap diperiksa saat gaya cocok', () => {
  const item={...quality,slot:1,fits:true,reason:'Perbandingan tidak dapat dipahami.',sourceId:1,
    sourceQuote:'Rapat selesai.',draftQuote:'Pesanan datang.'};
  expect(styleFailure('Pesanan datang.',{...item,coherent:false},style)).toBe(item.reason);
  expect(styleFailure('Pesanan datang.',{...item,original:false,reason:'Salinan sumber.'},style)).toBe('Salinan sumber.');
  expect(styleFitSchema.safeParse({items:[{...item,coherent:undefined}]}).success).toBe(false);
  expect(styleFailure('Pesanan datang.',{...item,original:undefined} as never,style)).toMatch(/belum lengkap/);
});

it('penyalinan peer wajib menunjuk draf lain dan kutipan persis', () => {
  const peers=[{slot:1,text:'Kardus meminta cuti.'},{slot:2,text:'Kardus meminta cuti. Kurir jadi saksi.'}];
  const item={...quality,slot:2,fits:true,original:false,reason:'Lelucon khas diulang.',sourceId:1,
    sourceQuote:'Rapat selesai.',draftQuote:'Kardus meminta cuti.',peerSlot:1,peerQuote:'Kardus meminta cuti.'};
  expect(styleFailure(peers[1].text,item,style,peers)).toBe(item.reason);
  for(const bad of [{peerSlot:2},{peerSlot:99},{peerQuote:'Tidak ada dalam draf.'},{original:true}]) {
    expect(styleFailure(peers[1].text,{...item,...bad},style,peers)).toMatch(/pembanding/);
  }
  expect(styleFailure(peers[1].text,{...item,peerSlot:null},style,peers)).toMatch(/pembanding/);
});

it('maksimal lima target per pemanggilan tetap melihat seluruh kandidat lain, peer batch dan semua sumber', async () => {
  const sources=Array.from({length:20},(_,index)=>({id:index+1,revision:1,text:'Referensi '+index}));
  const full={...style,version:{...style.version,blueprint:{...style.version.blueprint,sources,sourceCount:20}},selectedExamples:sources.slice(0,4)};
  const drafts=Array.from({length:10},(_,index)=>({slot:index+16,text:'Target '+index,profile:'Gaya',angle:'',device:''}));
  const peers=Array.from({length:15},(_,index)=>({slot:index+1,text:'Draf lolos '+index}));
  ask.mockImplementation(async(_name,_prompt,input)=>({items:input.drafts.map(({slot,text}:{slot:number;text:string})=>
    ({...quality,slot,fits:true,reason:'cocok',sourceId:1,sourceQuote:sources[0].text,draftQuote:text}))}));
  const grades=await gradeStyle('Pengalaman baru',drafts,full,peers);
  expect(grades.size).toBe(10);
  expect(ask).toHaveBeenCalledTimes(2);
  for(const [,prompt,input,,effort] of ask.mock.calls){
    expect(input.references).toEqual(sources);
    expect(input.drafts).toHaveLength(5);
    expect(input.peerDrafts).toHaveLength(20);
    const targetSlots=input.drafts.map(({slot}:{slot:number})=>slot);
    expect(input.peerDrafts).toEqual([...peers,...drafts.filter(draft=>!targetSlots.includes(draft.slot)).map(({slot,text})=>({slot,text}))]);
    expect(new Set([...input.drafts,...input.peerDrafts].map(({slot}:{slot:number})=>slot)).size).toBe(25);
    expect(prompt).toContain('Jangan menuntut emoji, makian, kapital, humor');
    expect(prompt).toContain('Sebagian sumber dapat berupa pertanyaan polos');
    expect(prompt).toContain('Kesamaan topik, gaya, atau susunan kalimat saja bukan kegagalan');
    expect(effort).toBe('medium');
  }
});

it.each(['missing','unexpected','duplicate'])('respons grup %s tidak menghapus penilaian unik dari grup lainnya', async kind=>{
  const drafts=Array.from({length:10},(_,index)=>({slot:index+1,text:'Draf '+index,profile:'Gaya',angle:'',device:''}));
  const verdict=({slot,text}:{slot:number;text:string})=>({...quality,slot,fits:true,reason:'cocok',sourceId:1,
    sourceQuote:style.version.blueprint.sources![0].text,draftQuote:text});
  ask.mockImplementation(async(_name,_prompt,input)=>{
    const items=input.drafts.map(verdict);
    if(input.drafts[0].slot===1){
      if(kind==='missing')return {items:[]};
      if(kind==='unexpected')return {items:[...items,{...items[0],slot:6}]};
      return {items:[...items,items[0]]};
    }
    return {items};
  });
  const grades=await gradeStyle('Pengalaman',drafts,style);
  expect([6,7,8,9,10].every(slot=>grades.has(slot))).toBe(true);
  expect(grades.has(1)).toBe(false);
  expect([...grades.keys()]).toEqual(kind==='duplicate'?[2,3,4,5,6,7,8,9,10]:[6,7,8,9,10]);
});

it('menunggu semua penilai paralel selesai sebelum meneruskan kegagalan provider', async()=>{
  const drafts=Array.from({length:10},(_,index)=>({slot:index+1,text:'Draf '+index,profile:'Gaya',angle:'',device:''}));
  let release!:()=>void;
  const delayed=new Promise<void>(resolve=>{release=resolve;});
  let siblingFinished=false,returned=false;
  ask.mockImplementation(async(_name,_prompt,input)=>{
    if(input.drafts[0].slot===1)throw new Error('provider failed');
    await delayed;siblingFinished=true;return {items:[]};
  });
  const observed=gradeStyle('Pengalaman',drafts,style).catch(error=>{returned=true;return error;});
  await Promise.resolve();await Promise.resolve();
  expect(ask).toHaveBeenCalledTimes(2);expect(returned).toBe(false);expect(siblingFinished).toBe(false);
  release();
  expect((await observed as Error).message).toBe('provider failed');expect(siblingFinished).toBe(true);
});

it('konteks lebih dari25, slot bertabrakan, atau penilaian peer sebagai target gagal tertutup', async () => {
  const draft={slot:1,text:'Pesanan datang.',profile:'Gaya',angle:'',device:''};
  await expect(gradeStyle('koki',[draft],style,[{slot:1,text:'Lama'}])).rejects.toMatchObject({status:502});
  await expect(gradeStyle('koki',[draft],style,Array.from({length:25},(_,index)=>({slot:index+2,text:'Lama'}))))
    .rejects.toMatchObject({status:502});
  expect(ask).not.toHaveBeenCalled();
  ask.mockResolvedValue({items:[{...quality,slot:2,fits:true,reason:'cocok',sourceId:1,sourceQuote:'Rapat selesai.',draftQuote:'Pesanan datang.'}]});
  expect((await gradeStyle('koki',[draft],style,[{slot:2,text:'Peer'}])).size).toBe(0);
});
