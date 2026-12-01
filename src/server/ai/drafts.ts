import { setTimeout as sleep } from 'node:timers/promises';
import type { Draft, Job } from '../../domain/types';
import { FREE_WRITING } from '../../domain/free-writing';
import { mode } from '../config';
import { getBatch, saveDraft, savePlan } from '../db/batches';
import { Problem } from '../errors';
import type { Report } from './blueprint';
import { demoCandidates } from './demo';
import { checkDraft } from './draft-check';
import { gradeRelevance, relevanceFailure } from './content-check';
import { ask } from './openai';
import { duplicatesText, findNovelty, loadCorpus } from './originality';
import { makePlan, reviseIdeas, type Pending } from './planning';
import { write } from './prompts/drafts';
import { writeSchema } from './schemas';

async function writeGroup(userPrompt: string, batchId: number, round: number, group: Pending[],
  corpus: string[], accepted: Draft[]) {
  if (mode === 'demo') {
    await sleep(210);
    const existing = [...corpus];
    return group.map(slot => {
      const item = demoCandidates(slot.slot, batchId, round).find(({ text }) => !duplicatesText(text, existing));
      if (item) existing.push(item.text);
      return { ...slot, ...item, text: item?.text };
    });
  }
  const { items } = await ask('write_drafts', write, {
    userPrompt, slots: group.map(({ slot, angle, feedback, avoid }) => ({ slot, angle, feedback, avoid })),
    existingDrafts: accepted.map(({ slot, text }) => ({ slot, text })),
  }, writeSchema);
  return group.map(slot => {
    const matches=items.filter(item=>item.slot===slot.slot);
    return {...slot,text:matches.length===1?matches[0].text.trim():undefined};
  });
}

export type DraftAudit = { slot: number; round: number; stage: string; passed: boolean; reason: string; text?: string; assessment?: unknown };
export async function generate(job: Job, previousText: string | undefined, report: Report,
  audit?: (event: DraftAudit) => void) {
  const id = job.batchId!;
  const batch = await getBatch(id);
  const filled = new Set(batch.drafts.map(({ slot }) => slot));
  const replacing = job.kind === 'replace';
  const show = (phase: string) => report(phase, replacing ? 0 : filled.size, replacing ? null : batch.targetCount);
  await show('Menyiapkan ide');
  const compatible = batch.plan?.length === batch.targetCount && batch.plan.every((slot,index)=>slot.slot===index+1 && slot.profile===FREE_WRITING && slot.device==='');
  const plan = compatible ? batch.plan! : await makePlan(id, batch.topic, batch.targetCount);
  if (!compatible) await savePlan(id, plan);
  const corpus = mode === 'demo' ? batch.drafts.map(draft => draft.text) : await loadCorpus();
  const historic = [...plan.map(item=>item.angle),...batch.drafts.map(item=>item.angle)];
  const accepted: Draft[] = batch.drafts.filter(draft=>!replacing||draft.slot!==job.slot);
  let pending: Pending[];
  if (replacing) {
    const old = batch.drafts.find(draft=>draft.slot===job.slot);
    if (!old) throw new Problem(404,'Draf tidak ditemukan.');
    if (old.text!==previousText) {
      if ((old.assessment as {jobId?:string}).jobId===job.id) return;
      throw new Problem(409,'Draf berubah sebelum penggantian. Coba lagi.');
    }
    pending=[{slot:old.slot,profile:FREE_WRITING,angle:old.angle,device:'',avoid:old.text,feedback:'Buat tulisan pengganti yang relevan dengan permintaan pengguna.'}];
    if (mode==='live') pending=await reviseIdeas(batch.topic,pending,historic);
  } else pending=plan.filter(slot=>!filled.has(slot.slot));
  for(let round=0;round<4&&pending.length;round++){
    const retry:Pending[]=[];
    for(let offset=0;offset<pending.length;offset+=5){
      await show('Menulis draf');
      const written=await writeGroup(batch.topic,id,round,pending.slice(offset,offset+5),corpus,accepted);
      const candidates:Draft[]=[];
      for(const item of written){
        const issue=checkDraft(item.text);
        if(issue||duplicatesText(item.text!,corpus)){
          const reason=issue||'Tulisan ini sudah ada. Buat tulisan lain sesuai permintaan pengguna.';
          retry.push({...item,avoid:item.text,feedback:reason,replan:!issue});
          audit?.({slot:item.slot,round,stage:issue?'format':'duplicate',passed:false,reason,text:item.text});
        }else candidates.push({...item,text:item.text!});
      }
      await show('Memeriksa relevansi isi');
      const relevance=await gradeRelevance(batch.topic,candidates);
      const topical=candidates.filter(item=>{
        const reason=mode==='demo'?'':relevanceFailure(item.text,relevance.get(item.slot),batch.topic);
        audit?.({slot:item.slot,round,stage:'relevance',passed:!reason,reason,text:item.text,assessment:relevance.get(item.slot)});
        if(!reason)return true;
        retry.push({...item,avoid:item.text,replan:true,feedback:reason});return false;
      });
      await show('Memeriksa pengulangan isi');
      const novelty=await findNovelty(topical,corpus,batch.topic);
      for(const item of topical){
        const verdict=novelty.get(item.slot);
        if(duplicatesText(item.text,corpus)||verdict?.repeats){
          const reason=verdict?.reason||'Tulisan ini sudah ada.';
          retry.push({...item,avoid:item.text,replan:true,feedback:reason});
          audit?.({slot:item.slot,round,stage:'novelty',passed:false,reason,assessment:verdict});continue;
        }
        await saveDraft(id,item,{jobId:job.id,generation:'free',relevance:relevance.get(item.slot),novelty:verdict??null},replacing,replacing?previousText:undefined);
        corpus.push(item.text);accepted.push(item);filled.add(item.slot);historic.push(item.angle);
        audit?.({slot:item.slot,round,stage:'saved',passed:true,reason:'',text:item.text});
        await show('Menyimpan draf');
      }
    }
    const replan=retry.filter(item=>item.replan);
    if(mode==='live'&&replan.length&&round<3){
      const updated=new Map((await reviseIdeas(batch.topic,replan,historic)).map(slot=>[slot.slot,slot]));
      pending=retry.map(slot=>updated.get(slot.slot)??slot);
      for(let index=0;index<plan.length;index++)if(updated.has(plan[index].slot))plan[index]=updated.get(plan[index].slot)!;
      await savePlan(id,plan);
    }else pending=retry;
  }
  if(pending.length)throw new Problem(422,replacing?'Belum ada pengganti yang lolos. Draf semula masih tersimpan.':'Sebagian slot belum lolos. Draf yang sudah lolos tetap tersimpan.');
}
