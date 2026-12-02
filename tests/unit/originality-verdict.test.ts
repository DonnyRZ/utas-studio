import { beforeEach, expect, it, vi } from 'vitest';
import type { NoveltyComparison, NoveltyReview } from '../../src/server/ai/schemas';
const ask=vi.hoisted(()=>vi.fn());
const nearestMatches=vi.hoisted(()=>vi.fn());
const cacheEmbeddings=vi.hoisted(()=>vi.fn());
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/db/client',()=>({pool:{query:vi.fn()}}));
vi.mock('../../src/server/ai/embeddings',()=>({cacheEmbeddings,nearestMatches}));
vi.mock('../../src/server/ai/openai',()=>({ask}));
import {findNovelty} from '../../src/server/ai/originality';
const draft={slot:1,text:'Tulisan baru.',profile:'bebas',angle:'',device:''};
const peer={slot:2,text:'Pembanding batch.'};
const comparison=(referenceId=1,referenceQuote='Sumber lain.',repeats=false,candidateQuote=draft.text):NoveltyComparison=>({
  referenceId,candidateQuote,referenceQuote,repeats,reason:repeats?'Ungkapan khas diulang.':'Inti yang diminta sama, pengungkapan tidak menyalin.',
});
const review=(batch:NoveltyComparison|null=null,nearest:NoveltyComparison|null=comparison()):NoveltyReview=>({slot:1,batch,nearest});
beforeEach(()=>{
  ask.mockReset();nearestMatches.mockReset();cacheEmbeddings.mockReset();
  nearestMatches.mockResolvedValue(['Sumber lain.']);cacheEmbeddings.mockResolvedValue(undefined);
});

it('satu panggilan mengikat persetujuan ke identitas dan kutipan serta mempertahankan putusan mentah',async()=>{
  const raw=review();ask.mockResolvedValue({items:[raw]});
  expect((await findNovelty([draft],['Sumber lain.'],'topik')).get(1)).toMatchObject({repeats:false,proofValid:true,rejection:null,reviews:[raw],
    evidence:{batch:null,nearest:{...raw.nearest,referenceText:'Sumber lain.'}}});
  expect(ask).toHaveBeenCalledTimes(1);expect(ask.mock.calls[0][0]).toBe('check_novelty');expect(ask.mock.calls[0][4]).toBe('medium');
  expect(ask.mock.calls[0][2]).toEqual({userPrompt:'topik',comparisons:[{slot:1,text:draft.text,nearest:[{id:1,text:'Sumber lain.'}]}],batchDrafts:[{slot:1,text:draft.text}]});
});

it.each([[false,false],[true,false],[false,true],[true,true]])('menggabungkan batch=%s dan nearest=%s dengan OR',async(batchCopies,nearestCopies)=>{
  const raw=review(comparison(2,peer.text,batchCopies),comparison(1,'Sumber lain.',nearestCopies));ask.mockResolvedValue({items:[raw]});
  expect((await findNovelty([draft],['Sumber lain.'],'topik',[peer])).get(1)).toMatchObject({
    repeats:batchCopies||nearestCopies,proofValid:true,rejection:batchCopies||nearestCopies?'copy':null,reviews:[raw],
  });
});

it.each(['missing','duplicate','unexpected'])('putusan target %s gagal tertutup dan tetap tersimpan',async(kind)=>{
  const raw=review();const items=kind==='missing'?[]:kind==='duplicate'?[raw,raw]:[raw,{...raw,slot:2}];ask.mockResolvedValue({items});
  const result=await findNovelty([draft],['Sumber lain.'],'topik',[peer]);
  expect(result.get(1)).toMatchObject({repeats:true,proofValid:false,rejection:'invalid-proof',returnedSlots:items.map(x=>x.slot)});
  expect(result.get(1)?.reviews).toEqual(items.filter(x=>x.slot===1));
  expect(result.get(1)?.unexpectedReviews).toEqual(items.filter(x=>x.slot!==1));expect(result.has(2)).toBe(false);
});

it('target hilang tidak menghapus penilaian lengkap target lain',async()=>{
  const later={...draft,slot:2,text:'Draf kedua.'};
  const valid={slot:2,batch:comparison(1,draft.text,false,later.text),nearest:comparison(1,'Sumber lain.',false,later.text)};
  ask.mockResolvedValue({items:[valid]});const result=await findNovelty([draft,later],[],'topik');
  expect(result.get(1)).toMatchObject({repeats:true,rejection:'invalid-proof'});
  expect(result.get(2)).toMatchObject({repeats:false,proofValid:true,reviews:[valid]});
});

it.each(['batch','nearest'] as const)('kelompok %s yang tersedia tidak boleh hilang atau null',async(scope)=>{
  for(const absent of [undefined,null]){
    ask.mockResolvedValueOnce({items:[{...review(comparison(2,peer.text)),[scope]:absent}]});
    expect((await findNovelty([draft],['Sumber lain.'],'topik',[peer])).get(1)).toMatchObject({repeats:true,rejection:'invalid-proof'});
  }
});

it('kelompok kosong wajib null sedangkan kelompok lain tetap diperiksa',async()=>{
  ask.mockResolvedValueOnce({items:[review(comparison(1,draft.text))]});
  expect((await findNovelty([draft],['Sumber lain.'],'topik')).get(1)?.reason).toMatch(/tidak tersedia/);
  nearestMatches.mockResolvedValue([]);ask.mockResolvedValueOnce({items:[review(comparison(2,peer.text),comparison())]});
  expect((await findNovelty([draft],[],'topik',[peer])).get(1)?.reason).toMatch(/tidak tersedia/);
  ask.mockResolvedValueOnce({items:[review(comparison(2,peer.text),null)]});
  expect((await findNovelty([draft],[],'topik',[peer])).get(1)).toMatchObject({repeats:false,proofValid:true,evidence:{nearest:null}});
});

it.each([{scope:'batch',id:1},{scope:'batch',id:99},{scope:'nearest',id:2}])('menolak identitas $scope=$id di luar kelompok atau slot sendiri',async({scope,id})=>{
  const raw=review(comparison(2,peer.text));const key=scope as 'batch'|'nearest';raw[key]={...raw[key]!,referenceId:id};ask.mockResolvedValue({items:[raw]});
  expect((await findNovelty([draft],['Sumber lain.'],'topik',[peer])).get(1)).toMatchObject({repeats:true,proofValid:false,rejection:'invalid-proof',reviews:[raw]});
});

it('ID nearest lokal tidak dapat menunjuk hasil milik target lain',async()=>{
  const later={...draft,slot:2,text:'Draf kedua.'};nearestMatches.mockImplementation(async(text:string)=>text===draft.text?['Referensi A.']:['Referensi B.','Referensi C.']);
  const first=review(comparison(2,later.text),comparison(2,'Referensi C.'));
  const second={slot:2,batch:comparison(1,draft.text,false,later.text),nearest:comparison(2,'Referensi C.',false,later.text)};
  ask.mockResolvedValue({items:[first,second]});const result=await findNovelty([draft,later],[],'topik');
  expect(result.get(1)).toMatchObject({repeats:true,rejection:'invalid-proof'});
  expect(result.get(2)).toMatchObject({repeats:false,evidence:{nearest:{referenceId:2,referenceText:'Referensi C.'}}});
  expect(ask.mock.calls[0][2].comparisons.map((x:{nearest:unknown[]})=>x.nearest)).toEqual([
    [{id:1,text:'Referensi A.'}],[{id:1,text:'Referensi B.'},{id:2,text:'Referensi C.'}],
  ]);
});

it.each([false,true])('kutipan palsu atau kosong gagal tertutup untuk repeats=%s',async(repeats)=>{
  for(const field of ['candidateQuote','referenceQuote'] as const)for(const quote of ['','Bukti yang tidak tertulis.']){
    const raw=review(null,{...comparison(1,'Sumber lain.',repeats),[field]:quote});ask.mockResolvedValueOnce({items:[raw]});
    expect((await findNovelty([draft],['Sumber lain.'],'topik')).get(1)).toMatchObject({
      repeats:true,proofValid:false,rejection:'invalid-proof',reviews:[raw],reason:expect.stringMatching(/Bukti kutipan/),
    });
  }
});

it('kutipan harus cocok dengan ID terpilih dan alasan tidak boleh kosong',async()=>{
  nearestMatches.mockResolvedValue(['Referensi A.','Referensi B.']);
  for(const pair of [comparison(1,'Referensi B.'),{...comparison(1,'Referensi A.'),reason:' \n '}]){
    ask.mockResolvedValueOnce({items:[review(null,pair)]});
    expect((await findNovelty([draft],[],'topik')).get(1)?.rejection).toBe('invalid-proof');
  }
});

it('petikan pembungkus dikanonisasi tanpa memotong Unicode 500 karakter atau mengubah respons mentah',async()=>{
  const text='🦊'.repeat(499)+'.',reference='🦉'.repeat(499)+'.';nearestMatches.mockResolvedValue([reference]);
  const raw=review(null,comparison(1,`“${reference}”`,false,`“${text}”`));ask.mockResolvedValue({items:[raw]});
  const result=(await findNovelty([{...draft,text}],[reference],'topik')).get(1)!;
  expect(result).toMatchObject({repeats:false,proofValid:true,reviews:[raw],evidence:{nearest:{candidateQuote:text,referenceQuote:reference}}});
  expect([...result.evidence.nearest!.candidateQuote]).toHaveLength(500);
});

it('kutipan yang membelah pasangan surrogate ditolak',async()=>{
  const text='🦊 baru.';ask.mockResolvedValue({items:[review(null,comparison(1,'Sumber lain.',false,text.slice(0,1)))]});
  expect((await findNovelty([{...draft,text}],['Sumber lain.'],'topik')).get(1)?.rejection).toBe('invalid-proof');
});

it.each(['reason','candidateQuote','referenceQuote'] as const)('Unicode mentah rusak pada %s tidak mengizinkan penyimpanan metadata',async(field)=>{
  const raw=review(null,{...comparison(),[field]:'Teks rusak\uD83D'});ask.mockResolvedValue({items:[raw]});
  expect((await findNovelty([draft],['Sumber lain.'],'topik')).get(1)).toMatchObject({
    repeats:true,proofValid:false,rejection:'invalid-proof',reviews:[raw],reason:expect.stringMatching(/Unicode/),
  });
});

it('seluruh 25 slot dan retrieval tetap tersedia dalam satu panggilan',async()=>{
  const accepted=Array.from({length:24},(_,i)=>({slot:i+2,text:'Draf diterima '+i}));ask.mockResolvedValue({items:[review(comparison(25,accepted[23].text))]});
  await findNovelty([draft],['Arsip awal.'],'topik',accepted);expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][2].batchDrafts).toEqual([...accepted,{slot:1,text:draft.text}]);
  expect(ask.mock.calls[0][2].comparisons[0].nearest).toEqual([{id:1,text:'Sumber lain.'}]);
  expect(nearestMatches).toHaveBeenCalledWith(draft.text,['Arsip awal.']);
});

it.each([
  [{slot:1,text:'Bertabrakan.'}],[{slot:2,text:'Satu.'},{slot:2,text:'Dua.'}],
  [{slot:0,text:'Nol.'}],[{slot:26,text:'Besar.'}],[{slot:2.5,text:'Pecahan.'}],
  Array.from({length:25},(_,i)=>({slot:i+2,text:'Melebihi batas '+i})),
].map(accepted=>({accepted})))('konteks batch tidak sah ditolak sebelum provider',async({accepted})=>{
  await expect(findNovelty([draft],[],'topik',accepted)).rejects.toMatchObject({status:502});
  expect(ask).not.toHaveBeenCalled();expect(cacheEmbeddings).not.toHaveBeenCalled();
});

it('tanpa pembanding melewati penilai, sedangkan error provider dengan peer diteruskan',async()=>{
  nearestMatches.mockResolvedValue([]);expect((await findNovelty([draft],[],'topik')).size).toBe(0);expect(ask).not.toHaveBeenCalled();
  ask.mockRejectedValue(new Error('Novelty provider unavailable'));
  await expect(findNovelty([draft],[],'topik',[peer])).rejects.toThrow('Novelty provider unavailable');
});
