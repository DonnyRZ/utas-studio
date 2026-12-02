import { beforeEach, expect, it, vi } from 'vitest';
import type { StyleContext } from '../../src/domain/types';
const ask=vi.hoisted(()=>vi.fn());
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/db/client',()=>({pool:{query:async()=>({rows:[]})}}));
vi.mock('../../src/server/ai/openai',()=>({ask}));
import {makePlan,reviseIdeas} from '../../src/server/ai/planning';
const source={id:1,revision:1,text:'Referensi tentang hal lain.'};
const style:StyleContext={libraryId:1,name:'Pilihan',version:{id:1,blueprint:{profiles:[],checks:[],sourceCount:1,sources:[source]}},selectedExamples:[source]};
beforeEach(()=>{ask.mockReset();});
it('perencanaan dan revisi menerima sumber gaya pilihan sejak awal, tetap membawa prompt pengguna',async()=>{
  ask.mockResolvedValue({items:[{slot:1,angle:'Pengalaman yang diminta pengguna'}]});
  const plan=await makePlan(1,'Keluhan pekerjaan',1,style);
  await reviseIdeas('Keluhan pekerjaan',[{...plan[0],feedback:'Penyampaian terlalu berupa nasihat'}],[],style);
  expect(ask).toHaveBeenCalledTimes(2);
  for(const call of ask.mock.calls){
    expect(call[2].userPrompt).toBe('Keluhan pekerjaan');
    expect(call[2].referenceStyle.examples).toEqual([source]);
  }
});

it.each([{style:undefined,effort:'low'},{style,effort:'medium'}])('merutekan perencanaan dan revisi ke $effort tanpa mengubah konteks atau slot',async selected=>{
  ask.mockResolvedValue({items:[{slot:1,angle:'Pengalaman yang diminta pengguna'}]});
  const plan=await makePlan(1,'Keluhan pekerjaan',1,selected.style);
  const pending=[{...plan[0],feedback:'Terlalu menjelaskan',avoid:'Tulisan lama',replan:true}];
  const original=structuredClone(pending);
  const revised=await reviseIdeas('Keluhan pekerjaan',pending,['Ide terdahulu'],selected.style);
  expect(ask.mock.calls.map(call=>({name:call[0],effort:call[4]}))).toEqual([
    {name:'plan_drafts',effort:selected.effort},{name:'revise_ideas',effort:selected.effort},
  ]);
  for(const call of ask.mock.calls){
    expect(call[2].userPrompt).toBe('Keluhan pekerjaan');
    expect(call[2].referenceStyle?.examples).toEqual(selected.style?[source]:undefined);
  }
  expect(ask.mock.calls[1][2].slots).toEqual([{slot:1,angle:plan[0].angle,feedback:'Terlalu menjelaskan',avoid:'Tulisan lama'}]);
  expect(ask.mock.calls[1][2].historic).toEqual(['Ide terdahulu']);
  expect(pending).toEqual(original);
  expect(revised[0]).toEqual({...pending[0],replan:false});
});
