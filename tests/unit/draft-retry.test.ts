import { beforeEach, expect, it, vi } from 'vitest';
import type { Draft, Job, Slot } from '../../src/domain/types';
const state=vi.hoisted(()=>({writes:[] as number[][],counts:new Map<number,number>(),saved:[] as Draft[],payloads:[] as Record<string,unknown>[]}));
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/db/client',()=>({pool:{query:vi.fn()}}));
vi.mock('../../src/server/db/batches',()=>({
  getBatch:async()=>({id:1,topic:'cari kerja susah',blueprint:{profiles:[{name:'Gaya lama',rules:[{instruction:'PAKSA_TEMPLATE'}]}]},
    profiles:['Gaya lama'],drafts:[],plan:null}),
  saveDraft:async(_id:number,draft:Draft)=>state.saved.push({...draft}),
  savePlan:async()=>undefined,
}));
vi.mock('../../src/server/ai/originality',()=>({loadCorpus:async()=>[],duplicatesText:()=>false,findNovelty:async()=>new Map()}));
vi.mock('../../src/server/ai/planning',()=>({
  makePlan:async()=>Array.from({length:25},(_,i)=>({slot:i+1,profile:'Kreatif bebas',angle:'Ide '+(i+1),device:''})),
  reviseIdeas:async(_topic:string,pending:Slot[])=>pending.map(item=>({...item,angle:'Ide baru',replan:false})),
}));
vi.mock('../../src/server/ai/openai',()=>({ask:async(name:string,_system:string,payload:Record<string,unknown>)=>{
  if(name==='write_drafts'){
    const slots=payload.slots as Slot[];state.writes.push(slots.map(item=>item.slot));state.payloads.push(payload);
    return {items:slots.map(({slot})=>{
      state.counts.set(slot,(state.counts.get(slot)??0)+1);
      return {slot,text:'Cari kerja susah: lamaran '+slot+' belum dibalas meski CV sudah diperbarui.'};
    })};
  }
  if(name==='grade_relevance')return {items:(payload.drafts as Draft[]).map(({slot,text})=>({
    slot,relevant:!(slot===4&&state.counts.get(slot)===1),
    evidence:text,reason:'Hubungan isi harus diperbaiki.',
  }))};
  throw new Error('Unexpected creative restriction: '+name);
}}));
import { generate, type DraftAudit } from '../../src/server/ai/drafts';

beforeEach(()=>{state.writes=[];state.saved=[];state.payloads=[];state.counts.clear();});
it('mengulang slot tak relevan tanpa mengubah draf lolos atau menerapkan referensi gaya',async()=>{
  const events:DraftAudit[]=[];
  await generate({id:'test',batchId:1,kind:'generate'} as Job,undefined,async()=>undefined,event=>events.push(event));
  expect(state.saved).toHaveLength(25);
  expect(state.writes.at(-1)).toEqual([4]);
  for(let slot=1;slot<=25;slot++)expect(state.counts.get(slot)).toBe(slot===4?2:1);
  expect(events.some(event=>event.slot===4&&event.stage==='relevance'&&!event.passed)).toBe(true);
  for(const payload of state.payloads){
    expect(payload.userPrompt).toBe('cari kerja susah');
    expect(payload).not.toHaveProperty('profiles');
    expect(JSON.stringify(payload)).not.toContain('PAKSA_TEMPLATE');
    expect(JSON.stringify(payload)).not.toContain('opening');
    expect(JSON.stringify(payload)).not.toContain('device');
  }
  // Similar lead-ins alone do not reject slot 4 or the other 24 drafts.
  expect(state.saved.filter(draft=>draft.text.startsWith('Cari kerja susah:'))).toHaveLength(25);
});
