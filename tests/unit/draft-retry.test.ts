import { beforeEach, expect, it, vi } from 'vitest';
import type { Draft, Job, Slot } from '../../src/domain/types';
import { punctuationIssue } from '../../src/domain/draft-rules';
import { colonOccurrences } from '../../src/server/ai/colon-check';
const state=vi.hoisted(()=>({targetCount:25,badPunctuation:'',dialogue:'',heading:'',writes:[] as number[][],counts:new Map<number,number>(),saved:[] as Draft[],payloads:[] as Record<string,unknown>[],
  savedAssessments:[] as Record<string,unknown>[],colonKinds:[] as ('dialogue'|'time'|'other')[],failColon:false,relevanceGate:undefined as Promise<void>|undefined,relevanceFinished:false}));
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/db/client',()=>({pool:{query:vi.fn()}}));
vi.mock('../../src/server/db/batches',()=>({
  getBatch:async()=>({id:1,topic:'cari kerja susah',blueprint:{profiles:[{name:'Gaya lama',rules:[{instruction:'PAKSA_TEMPLATE'}]}]},
    targetCount:state.targetCount,profiles:['Gaya lama'],drafts:[],plan:null}),
  saveDraft:async(_id:number,draft:Draft,assessment:Record<string,unknown>)=>{state.saved.push({...draft});state.savedAssessments.push(assessment);},
  savePlan:async()=>undefined,
}));
vi.mock('../../src/server/ai/originality',()=>({loadCorpus:async()=>[],duplicatesText:()=>false,findNovelty:async()=>new Map()}));
vi.mock('../../src/server/ai/planning',()=>({
  makePlan:async(_id:number,_topic:string,count:number)=>Array.from({length:count},(_,i)=>({slot:i+1,profile:'Kreatif bebas',angle:'Ide '+(i+1),device:''})),
  reviseIdeas:async(_topic:string,pending:Slot[])=>pending.map(item=>({...item,angle:'Ide baru',replan:false})),
}));
vi.mock('../../src/server/ai/openai',()=>({ask:async(name:string,_system:string,payload:Record<string,unknown>)=>{
  if(name==='write_drafts'){
    const slots=payload.slots as Slot[];state.writes.push(slots.map(item=>item.slot));state.payloads.push(payload);
    return {items:slots.map(({slot})=>{
      state.counts.set(slot,(state.counts.get(slot)??0)+1);
      return {slot,text:slot===2&&state.dialogue ? state.dialogue : slot===2&&state.heading&&state.counts.get(slot)===1 ? state.heading : 'Cari kerja susah, lamaran '+slot+' belum dibalas meski CV sudah diperbarui.'+(slot===2&&state.counts.get(slot)===1?state.badPunctuation:'')};
    })};
  }
  if(name==='grade_relevance'){
    await state.relevanceGate;state.relevanceFinished=true;
    return {items:(payload.drafts as Draft[]).map(({slot,text})=>({
    slot,relevant:!(slot===4&&state.counts.get(slot)===1),
    evidence:text,reason:'Hubungan isi harus diperbaiki.',
    // Deliberately contradictory obsolete fields must never control colon acceptance.
    dialogueColonsValid:!state.dialogue,colonReason:'Penilaian lama tidak digunakan.',
  }))};}
  if(name==='review_colons'){
    if(state.failColon)throw new Error('Dedicated colon provider failed');
    return {items:(payload.drafts as Draft[]).map(({slot,text})=>({slot,
    colons:colonOccurrences(text).map((item,index)=>({...item,kind:slot===2&&state.colonKinds.length?state.colonKinds[index]:text!==state.heading && !(slot===2&&state.badPunctuation===':'&&state.counts.get(slot)===1)?'dialogue':'other',
      reason:text===state.heading?'Label adalah judul, bukan pembicara.':'Penutur menyampaikan ucapan.'})),
  }))};}
  throw new Error('Unexpected creative restriction: '+name);
}}));
import { generate, type DraftAudit } from '../../src/server/ai/drafts';

beforeEach(()=>{state.targetCount=25;state.badPunctuation='';state.dialogue='';state.heading='';state.writes=[];state.saved=[];state.payloads=[];state.counts.clear();
  state.savedAssessments=[];state.colonKinds=[];state.failColon=false;state.relevanceGate=undefined;state.relevanceFinished=false;});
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
  expect(state.saved.filter(draft=>draft.text.startsWith('Cari kerja susah,'))).toHaveLength(25);
});

it.each([1, 7, 25])('membuat tepat %i draf dengan target progres yang sesuai', async count => {
  state.targetCount=count;
  const progress=vi.fn();
  await generate({id:'count',batchId:1,kind:'generate'} as Job,undefined,progress);
  expect(state.saved.map(draft=>draft.slot).sort((a,b)=>a-b)).toEqual(Array.from({length:count},(_,i)=>i+1));
  expect(progress.mock.calls.every(call=>call[2]===count)).toBe(true);
  expect(progress.mock.calls.at(-1)?.[1]).toBe(count);
});

it.each([':', ';', '—'])('menulis ulang hanya slot yang melanggar tanda baca %s', async punctuation => {
  state.targetCount=3;
  state.badPunctuation=punctuation;
  await generate({id:'punctuation',batchId:1,kind:'generate'} as Job,undefined,async()=>undefined);
  expect(state.writes).toEqual([[1,2,3],[2]]);
  expect(state.saved).toHaveLength(3);
  expect(state.saved.every(draft=>!(/[:;—]/u.test(draft.text)))).toBe(true);
  expect(state.payloads.at(-1)?.slots).toEqual([expect.objectContaining({slot:2,
    feedback:expect.stringMatching(punctuation===':'?/titik dua/i:/titik koma/i)})]);
});

it.each([
  'Pelamar: "Sudah seratus lamaran."\nRekruter: "Coba kirim lagi."',
  'Pelamar: Sudah seratus lamaran.\nRekruter: Coba kirim lagi.',
  'Koki: Bisa.\nPelanggan: Kak, bisa...?',
  'Koki: Siap...\nWajan: Lah...',
  'Rani: Halo. Dara: Hai.',
  'Rani:\nAku sudah pulang.',
])('mempertahankan dialog sah tanpa retry atau menghapus pembicaranya %s', async text => {
  state.targetCount=3;
  state.dialogue=text;
  await generate({id:'dialogue',batchId:1,kind:'generate'} as Job,undefined,async()=>undefined);
  expect(state.writes).toEqual([[1,2,3]]);
  expect(state.saved.find(draft=>draft.slot===2)?.text).toBe(state.dialogue);
  expect(state.saved).toHaveLength(3);
  expect(state.savedAssessments[state.saved.findIndex(draft=>draft.slot===2)]).toEqual(expect.objectContaining({
    colon:expect.objectContaining({valid:true,proofValid:true,colons:expect.any(Array)}),
  }));
});

it.each([
  {text:'Toko dibuka pukul 06:35.',kinds:['time'] as ('dialogue'|'time')[]},
  {text:'Penjaga: Toko dibuka pukul 06:35.',kinds:['dialogue','time'] as ('dialogue'|'time')[]},
])('menyimpan waktu dan campuran dialog tanpa menyebut colon waktu sebagai dialog $text',async({text,kinds})=>{
  state.targetCount=3;state.dialogue=text;state.colonKinds=kinds;
  await generate({id:'clock',batchId:1,kind:'generate'} as Job,undefined,async()=>undefined);
  expect(state.writes).toEqual([[1,2,3]]);expect(state.saved.find(draft=>draft.slot===2)?.text).toBe(text);
  const assessment=state.savedAssessments[state.saved.findIndex(draft=>draft.slot===2)];
  expect(assessment.colon).toMatchObject({valid:true,proofValid:true,colons:kinds.map(kind=>expect.objectContaining({kind}))});
});

it.each([
  'Catatan pelamar: "Seratus lamaran belum dibalas."',
  'Catatan pelamar: Seratus lamaran belum dibalas.',
  'Pukul 08:00 seratus lamaran belum dibalas.',
  'Lamaran dikirim lewat https://contoh.test.',
  ': Seratus lamaran belum dibalas.',
  'Kualifikasi pelamar\nSudah lulus: iya\nPengalaman: dua tahun\nKesiapan: sedang dipikirkan',
  'Harapan sebelum kerja: selesai cepat.\nYang terjadi: menunggu kabar.',
])('mengulang titik dua bukan dialog dari penilaian makna tanpa mengubah draf lain %s', async text => {
  state.targetCount=3;
  state.heading=text;
  expect(punctuationIssue(text)).toBe('');
  const events:DraftAudit[]=[];
  await generate({id:'quoted-heading',batchId:1,kind:'generate'} as Job,undefined,async()=>undefined,event=>events.push(event));
  expect(state.writes).toEqual([[1,2,3],[2]]);
  expect(state.saved).toHaveLength(3);
  expect(state.saved.some(draft=>draft.text===state.heading)).toBe(false);
  expect(events).toContainEqual(expect.objectContaining({slot:2,stage:'format',passed:false,
    reason:expect.stringContaining(text.startsWith(':')?'kedua sisi':'Label adalah judul, bukan pembicara.')}));
  expect(events).toContainEqual(expect.objectContaining({slot:2,stage:'colon',passed:false,
    assessment:expect.objectContaining({proofValid:!text.startsWith(':'),colons:expect.any(Array)})}));
});

it('menguras penilaian relevansi paralel sebelum meneruskan error kolon tanpa menyimpan draf',async()=>{
  state.targetCount=3;state.dialogue='Aku: Halo.';state.failColon=true;
  let release!:()=>void;state.relevanceGate=new Promise<void>(resolve=>{release=resolve;});
  let returned=false;
  const pending=generate({id:'failed-colon',batchId:1,kind:'generate'} as Job,undefined,async()=>undefined)
    .catch(error=>{returned=true;return error;});
  await vi.waitFor(()=>expect(state.writes).toHaveLength(1));
  expect(returned).toBe(false);expect(state.relevanceFinished).toBe(false);expect(state.saved).toHaveLength(0);
  release();expect((await pending as Error).message).toBe('Dedicated colon provider failed');
  expect(state.relevanceFinished).toBe(true);expect(state.saved).toHaveLength(0);
});
