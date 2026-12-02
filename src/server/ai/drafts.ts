import { setTimeout as sleep } from 'node:timers/promises';
import type { Draft, Job, StyleContext } from '../../domain/types';
import { FREE_WRITING } from '../../domain/free-writing';
import { mode } from '../config';
import { getBatch, saveDraft, savePlan, saveStyleContext } from '../db/batches';
import { Problem } from '../errors';
import type { Report } from './blueprint';
import { demoCandidates } from './demo';
import { checkDraft } from './draft-check';
import { gradeRelevance, relevanceFailure } from './content-check';
import { colonFailure, reviewColons } from './colon-check';
import { ask } from './openai';
import { duplicatesText, findNovelty, loadCorpus } from './originality';
import { makePlan, reviseIdeas, type Pending } from './planning';
import { write } from './prompts/drafts';
import { writeSchema } from './schemas';
import { punctuationInstruction } from '../../domain/draft-rules';
import { prepareStyle, styleWriterContext, styleWritingInstruction, gradeStyle, styleFailure } from './style-transfer';

async function writeGroup(userPrompt: string, batchId: number, round: number, group: Pending[],
  corpus: string[], accepted: Draft[], style?: StyleContext) {
  if (mode === 'demo') {
    await sleep(210);
    const existing = [...corpus];
    return group.map(slot => {
      const item = demoCandidates(slot.slot, batchId, round).find(({ text }) => !duplicatesText(text, existing));
      if (item) existing.push(item.text);
      return { ...slot, ...item, text: item?.text };
    });
  }
  const { items } = await ask('write_drafts', write + (style ? '\n' + styleWritingInstruction + '\n' + punctuationInstruction : ''), {
    userPrompt, slots: group.map(({ slot, angle, feedback, avoid }) => ({ slot, angle, feedback, avoid })),
    existingDrafts: accepted.map(({ slot, text }) => ({ slot, text })),
    ...(style ? { referenceStyle: styleWriterContext(style) } : {}),
  }, writeSchema, style ? 'medium' : 'low');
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
  const style = await prepareStyle(batch.topic, batch.styleContext);
  if (style && !batch.styleContext?.selectedExamples) await saveStyleContext(id, style);
  const compatible = batch.plan?.length === batch.targetCount && batch.plan.every((slot,index)=>slot.slot===index+1 && slot.profile===FREE_WRITING && slot.device==='');
  const plan = compatible ? batch.plan! : await makePlan(id, batch.topic, batch.targetCount, style);
  if (!compatible) await savePlan(id, plan);
  const corpus = mode === 'demo' ? batch.drafts.map(draft => draft.text) : [...await loadCorpus(), ...(style?.version.blueprint.sources?.map(source => source.text) ?? [])];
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
    pending=[{slot:old.slot,profile:FREE_WRITING,angle:old.angle,device:'',avoid:old.text,
      feedback:'Buat tulisan pengganti yang relevan dengan permintaan pengguna.'}];
    if (mode==='live') pending=await reviseIdeas(batch.topic,pending,historic,style);
  } else pending=plan.filter(slot=>!filled.has(slot.slot));
  const maxRounds = 8;
  for(let round=0;round<maxRounds&&pending.length;round++){
    const retry:Pending[]=[];
    for(let offset=0;offset<pending.length;offset+=10){
      await show('Menulis draf');
      const written=await writeGroup(batch.topic,id,round,pending.slice(offset,offset+10),corpus,accepted,style);
      const candidates:Draft[]=[];
      for(const item of written){
        const issue=checkDraft(item.text);
        if(issue||duplicatesText(item.text!,corpus)){
          const reason=issue||'Tulisan ini sudah ada. Buat tulisan lain sesuai permintaan pengguna.';
          retry.push({...item,avoid:item.text,feedback:reason,replan:!issue});
          audit?.({slot:item.slot,round,stage:issue?'format':'duplicate',passed:false,reason,text:item.text});
        }else candidates.push({...item,text:item.text!});
      }
      await show(style ? 'Memeriksa isi dan gaya' : 'Memeriksa relevansi isi');
      // These reviewers receive separate payloads. Wait for both even when one
      // fails, so retries cannot leave provider calls running in the background.
      const [contentReview, styleReview, colonReview] = await Promise.allSettled([
        gradeRelevance(batch.topic,candidates),
        style ? gradeStyle(batch.topic,candidates,style,accepted) : Promise.resolve(new Map()),
        reviewColons(candidates),
      ]);
      if (contentReview.status === 'rejected') throw contentReview.reason;
      if (styleReview.status === 'rejected') throw styleReview.reason;
      if (colonReview.status === 'rejected') throw colonReview.reason;
      const relevance=contentReview.value;
      const styleGrades=styleReview.value;
      const colonGrades=colonReview.value;
      const topical=candidates.filter(item=>{
        const formatReason=mode==='demo'?'':colonFailure(item.text,colonGrades.get(item.slot));
        if (item.text.includes(':')) audit?.({slot:item.slot,round,stage:'colon',passed:!formatReason,
          reason:formatReason,text:item.text,assessment:colonGrades.get(item.slot)});
        if(formatReason){
          audit?.({slot:item.slot,round,stage:'format',passed:false,reason:formatReason,text:item.text});
          retry.push({...item,avoid:item.text,feedback:formatReason});return false;
        }
        const reason=mode==='demo'?'':relevanceFailure(item.text,relevance.get(item.slot),batch.topic);
        audit?.({slot:item.slot,round,stage:'relevance',passed:!reason,reason,text:item.text,assessment:relevance.get(item.slot)});
        if(!reason)return true;
        retry.push({...item,avoid:item.text,replan:true,feedback:reason});return false;
      });
      const fitting = topical.filter(item => {
        const reason = style && mode !== 'demo' ? styleFailure(item.text, styleGrades.get(item.slot), style, [...accepted, ...candidates]) : '';
        if (style) audit?.({slot:item.slot,round,stage:'style',passed:!reason,reason,text:item.text,assessment:styleGrades.get(item.slot)});
        if (!reason) return true;
        retry.push({...item,avoid:item.text,feedback:reason,replan:true}); return false;
      });
      await show('Memeriksa pengulangan isi');
      const novelty=await findNovelty(fitting,corpus,batch.topic,accepted);
      for(const item of fitting){
        const verdict=novelty.get(item.slot);
        const duplicate=duplicatesText(item.text,corpus);
        const blocked=duplicate||verdict?.repeats===true;
        const reason=blocked ? (duplicate ? '' : verdict?.reason.trim())||'Tulisan ini sudah ada.' : '';
        if(verdict||blocked) audit?.({slot:item.slot,round,stage:'novelty',passed:!blocked,reason,text:item.text,assessment:verdict});
        if(blocked){
          retry.push({...item,avoid:item.text,replan:true,feedback:reason});
          continue;
        }
        const draft = style ? {...item,profile:style.name} : item;
        await saveDraft(id,draft,{jobId:job.id,generation:style?'reference-style':'free',styleVersion:style?.version.id,style:styleGrades.get(item.slot),relevance:relevance.get(item.slot),colon:colonGrades.get(item.slot)??null,novelty:verdict??null},replacing,replacing?previousText:undefined);
        corpus.push(item.text);accepted.push(item);filled.add(item.slot);historic.push(item.angle);
        audit?.({slot:item.slot,round,stage:'saved',passed:true,reason:'',text:item.text});
        await show('Menyimpan draf');
      }
    }
    const replan=retry.filter(item=>item.replan);
    if(mode==='live'&&replan.length&&round<maxRounds-1){
      const updated=new Map((await reviseIdeas(batch.topic,replan,historic,style)).map(slot=>[slot.slot,slot]));
      pending=retry.map(slot=>updated.get(slot.slot)??slot);
      for(let index=0;index<plan.length;index++)if(updated.has(plan[index].slot))plan[index]=updated.get(plan[index].slot)!;
      await savePlan(id,plan);
    }else pending=retry;
  }
  if(pending.length)throw new Problem(422,replacing?'Belum ada pengganti yang lolos. Draf semula masih tersimpan.':'Sebagian slot belum lolos. Draf yang sudah lolos tetap tersimpan.');
}
