import { beforeEach, expect, it, vi } from 'vitest';
import type { Draft, Job, Slot, StyleContext } from '../../src/domain/types';

const state=vi.hoisted(()=>({
  counts:new Map<number,number>(), saved:[] as {draft:Draft;attempt:number}[], writes:[] as Record<string,unknown>[],
  reviews:[] as Record<string,unknown>[], failureRounds:1, copyPeer:1,
}));
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/db/client',()=>({pool:{query:vi.fn()}}));
const first={slot:1,text:'Kardus meminta cuti.',profile:'Gaya',angle:'Draf pertama',device:''};
const source={id:1,revision:1,text:'Rapat selesai. Tugasnya belum punya pemilik.'};
const style:StyleContext={libraryId:1,name:'Gaya',version:{id:1,blueprint:{profiles:[],checks:[],sourceCount:1,sources:[source]}},selectedExamples:[source]};
vi.mock('../../src/server/db/batches',()=>({
  getBatch:async()=>({id:1,topic:'Susah jualan online',targetCount:3,drafts:[first],plan:null,styleContext:style}),
  saveDraft:async(_id:number,draft:Draft)=>state.saved.push({draft:{...draft},attempt:state.counts.get(draft.slot)!}),
  savePlan:async()=>undefined,saveStyleContext:async()=>undefined,
}));
vi.mock('../../src/server/ai/originality',()=>({loadCorpus:async()=>[],duplicatesText:()=>false,findNovelty:async()=>new Map()}));
vi.mock('../../src/server/ai/planning',()=>({
  makePlan:async()=>Array.from({length:3},(_,index)=>({slot:index+1,profile:'Kreatif bebas',angle:'Ide '+index,device:''})),
  reviseIdeas:async(_topic:string,pending:Slot[])=>pending.map(item=>({...item,angle:'Ide diperbaiki',replan:false})),
}));
vi.mock('../../src/server/ai/openai',()=>({ask:async(name:string,_system:string,payload:Record<string,unknown>)=>{
  if(name==='write_drafts'){
    state.writes.push(structuredClone(payload));
    return {items:(payload.slots as Slot[]).map(({slot})=>{
      const attempt=(state.counts.get(slot)??0)+1;state.counts.set(slot,attempt);
      return {slot,text:slot===2&&attempt<=state.failureRounds?'Kompor memakan jarak pesanan.':
        slot===3&&attempt===1?(state.copyPeer===1?'Kardus meminta cuti.':'Kompor memakan jarak pesanan.')+' Kurir jadi saksi.':
        'Pesanan '+slot+' datang saat warung baru tutup.'};
    })};
  }
  if(name==='grade_relevance')return {items:(payload.drafts as Draft[]).map(({slot,text})=>({
    slot,relevant:true,evidence:text,reason:'Relevan.',
  }))};
  if(name==='grade_style_transfer'){
    state.reviews.push(structuredClone(payload));
    const drafts=payload.drafts as Draft[];
    return {items:drafts.map(({slot,text})=>{
      const unclear=slot===2&&state.counts.get(slot)!<=state.failureRounds;
      const copy=slot===3&&state.counts.get(slot)===1;
      const peer=copy?[...(payload.peerDrafts as Draft[]),...drafts].find(item=>item.slot===state.copyPeer):undefined;
      return {slot,fits:true,coherent:!unclear,original:!copy,
        reason:unclear?'Hubungan kompor dan jarak tidak dapat dipahami.':copy?'Lelucon khas draf lain diulang.':'Gaya sesuai.',
        draftQuote:text,sourceId:source.id,sourceQuote:source.text,peerSlot:peer?.slot??null,peerQuote:peer?.text??''};
    })};
  }
  throw new Error('Unexpected call '+name);
}}));
import { generate, type DraftAudit } from '../../src/server/ai/drafts';

beforeEach(()=>{state.counts.clear();state.saved=[];state.writes=[];state.reviews=[];state.failureRounds=1;state.copyPeer=1;});

it.each([1,2])('menolak draf tidak jelas dan penyalinan peer%i sebelum menyimpan, lalu memperbaiki hanya slot gagal',async peer=>{
  state.copyPeer=peer;
  const events:DraftAudit[]=[];
  await generate({id:'native',kind:'generate',batchId:1} as Job,undefined,async()=>undefined,event=>events.push(event));
  expect(state.writes.map(payload=>(payload.slots as Slot[]).map(item=>item.slot))).toEqual([[2,3],[2,3]]);
  expect(state.saved.map(({draft,attempt})=>({slot:draft.slot,attempt}))).toEqual([{slot:2,attempt:2},{slot:3,attempt:2}]);
  expect(state.saved.some(({draft})=>draft.text.includes('Kompor')||draft.text.includes('Kurir'))).toBe(false);
  expect(first.text).toBe('Kardus meminta cuti.');
  expect(state.reviews[0].peerDrafts).toEqual([{slot:1,text:first.text}]);
  expect((state.reviews[0].drafts as Draft[]).map(item=>item.slot)).toEqual([2,3]);
  expect(state.writes[1].slots).toEqual([
    expect.objectContaining({slot:2,feedback:'Hubungan kompor dan jarak tidak dapat dipahami.'}),
    expect.objectContaining({slot:3,feedback:'Lelucon khas draf lain diulang.'}),
  ]);
  expect(events.filter(event=>event.stage==='style'&&!event.passed).map(event=>event.slot)).toEqual([2,3]);
});

it('retry native dapat pulih pada putaran kedelapan tanpa mengulang draf yang sudah lolos',async()=>{
  state.failureRounds=7;
  await generate({id:'eight',kind:'generate',batchId:1} as Job,undefined,async()=>undefined);
  expect(state.counts.get(2)).toBe(8);
  expect(state.counts.get(3)).toBe(2);
  expect(state.saved.map(({draft,attempt})=>({slot:draft.slot,attempt}))).toEqual([{slot:3,attempt:2},{slot:2,attempt:8}]);
  expect(state.reviews.at(-1)?.peerDrafts).toEqual([
    {slot:1,text:first.text},{slot:3,text:'Pesanan 3 datang saat warung baru tutup.'},
  ]);
});

it('berhenti setelah delapan putaran, menyimpan hasil lolos dan tidak menyimpan slot gagal',async()=>{
  state.failureRounds=8;
  await expect(generate({id:'bounded',kind:'generate',batchId:1} as Job,undefined,async()=>undefined)).rejects.toMatchObject({status:422});
  expect(state.counts.get(2)).toBe(8);
  expect(state.saved.map(({draft})=>draft.slot)).toEqual([3]);
});
