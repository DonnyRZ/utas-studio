import { beforeEach, expect, it, vi } from 'vitest';
import type { Example, Profile } from '../../src/domain/types';
const ask=vi.hoisted(()=>vi.fn());
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/ai/openai',()=>({ask}));
import { buildBlueprint } from '../../src/server/ai/blueprint';

const sources:Example[]=[{id:1,revision:2,text:'Dia bilang “nanti”, lalu pulang.'},
  {id:2,revision:1,text:'Roti habis sebelum teh diseduh.'}];
const observation=(source:Example)=>({id:source.id,quote:source.text,voice:'Percakapan',relatability:'Pengalaman sehari-hari',
  perspective:'Pribadi',humor:'Tidak wajib',rhythm:'Bervariasi',expression:'Ejaan biasa'});
const profile:Profile={name:'Percakapan',summary:'Ungkapan sehari-hari.',minEmoji:0,maxEmoji:2,maxCharacters:500,
  miniExample:'Jam tanganku menunggu waktu yang tepat untuk berhenti.',
  rules:[{dimension:'Suara',instruction:'Penyampaian percakapan.',core:false,evidence:[{id:1,revision:2,quote:'lalu pulang.'}]}]};
const setup=(initial:ReturnType<typeof observation>[],repair:ReturnType<typeof observation>[])=>{
  ask.mockImplementation(async(name:string)=>{
    if(name==='observe_examples')return {items:initial};
    if(name==='repair_example_observations')return {items:repair};
    if(name==='synthesize_blueprint')return {profiles:[profile]};
    throw new Error('Unexpected call '+name);
  });
};
beforeEach(()=>{ask.mockReset();});

it('memperbaiki petikan internal sekali tanpa mengubah deskripsi atau observasi yang valid',async()=>{
  const valid=observation(sources[1]);
  const bad={...observation(sources[0]),quote:'Dia bilang nanti'};
  const initial=[bad,valid];
  const before=structuredClone(initial);
  setup(initial,[{...observation(sources[0]),voice:'JANGAN GANTI',quote:'Dia bilang “nanti”'}]);
  const result=await buildBlueprint(sources,async()=>undefined);
  expect(result.observations?.[0]).toEqual(expect.objectContaining({...bad,quote:'Dia bilang “nanti”',revision:2}));
  expect(result.observations?.[1]).toEqual(expect.objectContaining({...valid,revision:1}));
  expect(initial).toEqual(before);
  const repairs=ask.mock.calls.filter(call=>call[0]==='repair_example_observations');
  expect(repairs).toHaveLength(1);
  expect(repairs[0][2]).toEqual({sources:[sources[0]],previousObservations:[bad]});
  const synthesized=ask.mock.calls.find(call=>call[0]==='synthesize_blueprint')![2];
  expect(synthesized.observations).toEqual(result.observations);
  expect(ask.mock.calls.map(call=>({name:call[0],effort:call[4]}))).toEqual([
    {name:'observe_examples',effort:'medium'},{name:'repair_example_observations',effort:'medium'},
    {name:'synthesize_blueprint',effort:'medium'},
  ]);
});

it.each(['missing','duplicate'])('mengamati ulang hanya ID %s satu kali',async kind=>{
  const duplicate={...observation(sources[0]),voice:'Konflik'};
  const initial=kind==='missing'?[observation(sources[1])]:[observation(sources[0]),duplicate,observation(sources[1])];
  const repair={...observation(sources[0]),voice:'Hasil pengamatan ulang'};
  setup(initial,[repair]);
  const result=await buildBlueprint(sources,async()=>undefined);
  expect(result.observations?.[0].voice).toBe(repair.voice);
  expect(result.observations?.[1]).toEqual(expect.objectContaining(observation(sources[1])));
  expect(ask.mock.calls.filter(call=>call[0]==='repair_example_observations')).toHaveLength(1);
  expect(ask.mock.calls.find(call=>call[0]==='repair_example_observations')![2]).toEqual({
    sources:[sources[0]],previousObservations:initial.filter(item=>item.id===1),
  });
});

it('tidak meminta ulang observasi yang seluruhnya valid',async()=>{
  setup(sources.map(observation),[]);
  const result=await buildBlueprint(sources,async()=>undefined);
  expect(result.observations?.map(({id,quote})=>({id,quote}))).toEqual(sources.map(({id,text})=>({id,quote:text})));
  expect(ask.mock.calls.map(call=>call[0])).toEqual(['observe_examples','synthesize_blueprint']);
});

it.each([
  [{...observation(sources[0]),quote:'Masih tidak ada'}],
  [],
  [observation(sources[0]),observation(sources[0])],
  [{...observation(sources[0]),id:99}],
  [observation(sources[1])],
].map(items=>({items})))('gagal tertutup jika respons perbaikan tetap tidak valid %j',async({items:repaired})=>{
  setup([{...observation(sources[0]),quote:'Bukan sumber'},observation(sources[1])],repaired);
  await expect(buildBlueprint(sources,async()=>undefined)).rejects.toMatchObject({status:422});
  expect(ask.mock.calls.filter(call=>call[0]==='repair_example_observations')).toHaveLength(1);
  expect(ask.mock.calls.some(call=>call[0]==='synthesize_blueprint')).toBe(false);
});

it('menolak ID di luar kelompok sumber sebelum menyusun blueprint',async()=>{
  setup([...sources.map(observation),{...observation(sources[0]),id:99}],[]);
  await expect(buildBlueprint(sources,async()=>undefined)).rejects.toMatchObject({status:422});
  expect(ask).toHaveBeenCalledTimes(1);
});

it('analisis dan validasi live memakai penalaran medium sambil mempertahankan sumber held-out terpisah',async()=>{
  const examples=[...sources,{id:3,revision:1,text:'Koper menunggu liburan, jadwalnya menunggu cuti.'},
    {id:4,revision:1,text:'Tetangga menyiram tanaman sebelum berangkat pagi.'},
    {id:5,revision:1,text:'Motor mogok saat lampu lalu lintas berubah hijau.'}];
  ask.mockImplementation(async(name:string,_instructions:string,payload:unknown)=>{
    if(name==='observe_examples')return {items:(payload as Example[]).map(observation)};
    if(name==='synthesize_blueprint')return {profiles:[profile]};
    if(name==='validate_blueprint')return {items:[{id:5,profile:profile.name,fits:true,rationale:'Penyampaian sekeluarga.'}]};
    throw new Error('Unexpected call '+name);
  });
  const result=await buildBlueprint(examples,async()=>undefined);
  expect(ask.mock.calls.map(call=>({name:call[0],effort:call[4]}))).toEqual([
    {name:'observe_examples',effort:'medium'},{name:'synthesize_blueprint',effort:'medium'},
    {name:'validate_blueprint',effort:'medium'},
  ]);
  expect(ask.mock.calls[0][2]).toEqual(examples.slice(0,4));
  expect(ask.mock.calls[1][2].sources).toEqual(examples.slice(0,4));
  expect(ask.mock.calls[2][2].examples).toEqual([examples[4]]);
  expect(result.observations?.map(item=>item.id)).toEqual([1,2,3,4]);
  expect(result.checks).toEqual([{id:5,profile:profile.name,fits:true,rationale:'Penyampaian sekeluarga.'}]);
});
