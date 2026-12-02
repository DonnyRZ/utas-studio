import { beforeEach, expect, it, vi } from 'vitest';
import type { Draft, Job, Slot } from '../../src/domain/types';
import type { NoveltyVerdict } from '../../src/server/ai/originality';

const state=vi.hoisted(()=>({counts:new Map<number,number>(),saved:[] as Draft[],writes:[] as number[][],
  novelty:[] as {comparisons:{slot:number;text:string;nearest:{id:number;text:string}[]}[];batchDrafts:{slot:number;text:string}[]}[],
  assessments:[] as {novelty:NoveltyVerdict}[],referenceProof:'exact' as 'exact'|'wrapped'|'fabricated'|'fabricated-approval'}));
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/db/client',()=>({pool:{query:async()=>({rows:[{text:'Bantal ruang rapat mengajukan cuti.'}]})}}));
vi.mock('../../src/server/ai/embeddings',()=>({cacheEmbeddings:async()=>undefined,nearestMatches:async()=>['Arsip berbeda.']}));
const accepted:Draft={slot:1,text:'Bantal ruang rapat mengajukan cuti.',profile:'bebas',angle:'',device:''};
vi.mock('../../src/server/db/batches',()=>({
  getBatch:async()=>({id:1,topic:'Rapat yang terlalu panjang',targetCount:3,drafts:[accepted],plan:null}),
  saveDraft:async(_id:number,draft:Draft,assessment:{novelty:NoveltyVerdict})=>{state.saved.push({...draft});state.assessments.push(assessment);},savePlan:async()=>undefined,
}));
vi.mock('../../src/server/ai/planning',()=>({
  makePlan:async()=>Array.from({length:3},(_,i)=>({slot:i+1,profile:'bebas',angle:'Ide '+i,device:''})),
  reviseIdeas:async(_topic:string,pending:Slot[])=>pending,
}));
vi.mock('../../src/server/ai/openai',()=>({ask:async(name:string,_prompt:string,payload:Record<string,unknown>)=>{
  if(name==='write_drafts'){
    const slots=payload.slots as Slot[];state.writes.push(slots.map(x=>x.slot));
    return {items:slots.map(({slot})=>{
      const count=(state.counts.get(slot)??0)+1;state.counts.set(slot,count);
      return {slot,text:slot===2&&count===1?'Bantal ruang rapat meminta libur.':'Rapat '+slot+' selesai ketika matahari pulang.'};
    })};
  }
  if(name==='grade_relevance')return {items:(payload.drafts as Draft[]).map(({slot,text})=>({slot,relevant:true,evidence:text,reason:'Sesuai.'}))};
  if(name==='check_novelty'){
    const input=payload as unknown as typeof state.novelty[number];state.novelty.push(structuredClone(input));
    return {items:input.comparisons.map(({slot,text,nearest})=>{
      const first=slot===2&&state.counts.get(slot)===1;
      const repeats=first&&state.referenceProof!=='fabricated-approval';
      const referenceQuote=first?(state.referenceProof==='wrapped'?`“${accepted.text}”`
        :state.referenceProof.startsWith('fabricated')?'Bukti yang tidak ada pada sumber.':accepted.text):accepted.text;
      return {slot,batch:{referenceId:accepted.slot,repeats,reason:repeats?'Perbandingan khas draf yang sudah tersimpan diulang.':'Pengungkapan berbeda.',candidateQuote:text,referenceQuote},
        nearest:nearest.length?{referenceId:nearest[0].id,repeats:false,reason:'Arsip memakai ungkapan berbeda.',candidateQuote:text,referenceQuote:nearest[0].text}:null};
    })};
  }
  throw new Error('Unexpected provider call '+name);
}}));
import { generate, type DraftAudit } from '../../src/server/ai/drafts';
import * as originality from '../../src/server/ai/originality';

beforeEach(()=>{state.counts.clear();state.saved=[];state.writes=[];state.novelty=[];state.assessments=[];state.referenceProof='exact';});
it('memeriksa peer tersimpan di luar nearest, mengulang hanya slot gagal dan mempertahankan semua hasil lolos',async()=>{
  const events:DraftAudit[]=[];
  await generate({id:'native-novelty',kind:'generate',batchId:1} as Job,undefined,async()=>undefined,event=>events.push(event));
  expect(state.writes).toEqual([[2,3],[2]]);
  expect(state.saved.map(x=>x.slot)).toEqual([3,2]);
  expect(state.saved.some(x=>x.text.includes('meminta libur'))).toBe(false);
  expect(state.counts.get(2)).toBe(2);expect(state.counts.get(3)).toBe(1);
  expect(state.novelty[0].batchDrafts).toEqual([
    {slot:1,text:accepted.text},{slot:2,text:'Bantal ruang rapat meminta libur.'},
    {slot:3,text:'Rapat 3 selesai ketika matahari pulang.'},
  ]);
  expect(state.novelty[1].batchDrafts).toEqual([
    {slot:1,text:accepted.text},{slot:3,text:'Rapat 3 selesai ketika matahari pulang.'},
    {slot:2,text:'Rapat 2 selesai ketika matahari pulang.'},
  ]);
  expect(state.novelty).toHaveLength(2);
  expect(state.novelty.every(input=>input.comparisons.every(x=>x.nearest.every(item=>item.text!==accepted.text)))).toBe(true);
  expect(events).toContainEqual(expect.objectContaining({slot:2,stage:'novelty',passed:false,
    reason:'Perbandingan khas draf yang sudah tersimpan diulang.'}));
  expect(accepted.text).toBe('Bantal ruang rapat mengajukan cuti.');
  const saved=state.assessments[0].novelty;
  expect(saved).toMatchObject({proofValid:true,rejection:null,reviews:[{batch:{referenceId:1},nearest:{referenceId:1}}],
    evidence:{batch:{referenceText:accepted.text},nearest:{referenceText:'Arsip berbeda.'}}});
  expect(events).toContainEqual(expect.objectContaining({slot:3,stage:'novelty',passed:true,assessment:saved}));
});

it.each([
  {proof:'wrapped' as const,rejection:'copy',reason:'Perbandingan khas draf yang sudah tersimpan diulang.'},
  {proof:'fabricated' as const,rejection:'invalid-proof',reason:'Bukti kutipan perbandingan orisinalitas belum sesuai dengan teks asli.'},
  {proof:'fabricated-approval' as const,rejection:'invalid-proof',reason:'Bukti kutipan perbandingan orisinalitas belum sesuai dengan teks asli.'},
])('bukti $proof yang tidak mengizinkan penyimpanan hanya mengulang slot gagal',async({proof,reason,rejection})=>{
  state.referenceProof=proof;
  const events:DraftAudit[]=[];
  await generate({id:'native-invalid-copy-proof',kind:'generate',batchId:1} as Job,undefined,async()=>undefined,event=>events.push(event));
  expect(state.writes).toEqual([[2,3],[2]]);
  expect(state.saved.map(item=>item.slot)).toEqual([3,2]);
  expect(state.saved.some(item=>item.text==='Bantal ruang rapat meminta libur.')).toBe(false);
  expect(state.counts.get(2)).toBe(2);expect(state.counts.get(3)).toBe(1);
  expect(events).toContainEqual(expect.objectContaining({slot:2,stage:'novelty',passed:false,
    reason,assessment:expect.objectContaining({rejection,reviews:[expect.objectContaining({batch:expect.any(Object),nearest:expect.any(Object)})]})}));
  const rejected=events.find(event=>event.slot===2&&event.stage==='novelty'&&!event.passed)!.assessment as NoveltyVerdict;
  expect(rejected.reviews[0].batch?.referenceQuote).toBe(proof==='wrapped'?`“${accepted.text}”`:'Bukti yang tidak ada pada sumber.');
  if(proof==='wrapped')expect(rejected.evidence.batch?.referenceQuote).toBe(accepted.text);
  expect(state.assessments.every(item=>item.novelty.reviews[0].batch&&item.novelty.reviews[0].nearest)).toBe(true);
  expect(state.novelty).toHaveLength(2);
  expect(accepted.text).toBe('Bantal ruang rapat mengajukan cuti.');
});

it('flag menyalin tetap memblokir meskipun alasan agregat kosong dan hanya slot itu yang diulang',async()=>{
  const realFindNovelty=originality.findNovelty;
  const spy=vi.spyOn(originality,'findNovelty').mockImplementation(async(...args)=>{
    const result=await realFindNovelty(...args);
    const failed=result.get(2);
    if(failed?.repeats)result.set(2,{...failed,reason:''});
    return result;
  });
  try{
    const events:DraftAudit[]=[];
    await generate({id:'empty-copy-reason',kind:'generate',batchId:1} as Job,undefined,async()=>undefined,event=>events.push(event));
    expect(state.writes).toEqual([[2,3],[2]]);
    expect(state.saved.map(item=>item.slot)).toEqual([3,2]);
    expect(state.saved.some(item=>item.text==='Bantal ruang rapat meminta libur.')).toBe(false);
    expect(state.counts.get(2)).toBe(2);expect(state.counts.get(3)).toBe(1);
    expect(events).toContainEqual(expect.objectContaining({slot:2,stage:'novelty',passed:false,
      reason:'Tulisan ini sudah ada.',assessment:expect.objectContaining({repeats:true,reason:''})}));
    expect(accepted.text).toBe('Bantal ruang rapat mengajukan cuti.');
  }finally{spy.mockRestore();}
});
