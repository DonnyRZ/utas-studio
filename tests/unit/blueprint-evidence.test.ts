import { beforeEach, expect, it, vi } from 'vitest';
import type { Example, Profile } from '../../src/domain/types';
const ask=vi.hoisted(()=>vi.fn());
vi.mock('../../src/server/config',()=>({mode:'live'}));
vi.mock('../../src/server/ai/openai',()=>({ask}));
import { repairBlueprintEvidence } from '../../src/server/ai/blueprint-evidence';
import { verifyProfiles } from '../../src/server/ai/blueprint-validation';
import { buildBlueprint } from '../../src/server/ai/blueprint';

const sources:Example[]=[
  {id:1,revision:2,text:'Aku sudah pulang. Pekerjaannya belum.'},
  {id:2,revision:1,text:'Berkas lamaran dibawa hujan sebelum wawancara.'},
];
const profile:Profile={name:'Percakapan',summary:'Perasaan sehari-hari.',minEmoji:0,maxEmoji:2,maxCharacters:500,
  miniExample:'Membuat roti membuatku menghitung waktu dengan sabar.',
  rules:[
    {dimension:'Suara',instruction:'Pengalaman disampaikan seperti percakapan.',core:true,evidence:[{id:1,revision:2,quote:'Aku sudah pulang.'}]},
    {dimension:'Ritme',instruction:'Ada perbedaan irama antarcontoh.',core:false,evidence:[{id:2,revision:1,quote:'kutipan buatan'}]},
  ]};
const correct={id:2,revision:1,quote:sources[1].text};
beforeEach(()=>{ask.mockReset();});

it('memperbaiki hanya bukti gagal sekali dan mempertahankan semua kata serta flag',async()=>{
  const original=structuredClone(profile);
  ask.mockResolvedValue({items:[{profileIndex:0,ruleIndex:1,sourceIds:[2]}]});
  const result=await repairBlueprintEvidence([original],sources);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(ask.mock.calls[0][0]).toBe('repair_blueprint_evidence');
  expect(ask.mock.calls[0][2]).toEqual({targets:[expect.objectContaining({profileIndex:0,ruleIndex:1})],sources});
  expect(result.profiles).toEqual([{...profile,rules:[profile.rules[0],{...profile.rules[1],evidence:[correct]}]}]);
  expect(original).toEqual(profile);
  expect(result.evidenceRepairs).toEqual([{profileIndex:0,ruleIndex:1,before:profile.rules[1].evidence,after:[correct]}]);
  expect(()=>verifyProfiles(result.profiles,sources)).not.toThrow();
});

it('menormalkan pembatas kutipan tanpa meminta perbaikan jika isinya sudah persis',async()=>{
  const valid={...profile,rules:[{...profile.rules[0],evidence:[{id:1,revision:2,quote:'“Aku sudah pulang.”'}]}]};
  const result=await repairBlueprintEvidence([valid],sources);
  expect(result.profiles[0].rules[0].evidence[0].quote).toBe('Aku sudah pulang.');
  expect(result.evidenceRepairs).toEqual([]); expect(ask).not.toHaveBeenCalled();
});

it.each([
  {items:[{profileIndex:0,ruleIndex:1,sourceIds:[2]},{profileIndex:0,ruleIndex:1,sourceIds:[2]}]},
  {items:[]},
  {items:[{profileIndex:0,ruleIndex:0,sourceIds:[2]}]},
  {items:[{profileIndex:0,ruleIndex:1,sourceIds:[5]}]},
  {items:[{profileIndex:0,ruleIndex:1,sourceIds:[2,2]}]},
  {items:[{profileIndex:0,ruleIndex:1,sourceIds:[2,99]}]},
  {items:[{profileIndex:0,ruleIndex:1,sourceIds:[]}]},
])('menolak respons tidak lengkap, ganda, atau di luar sumber pelatihan',async response=>{
  ask.mockResolvedValue(response);
  await expect(repairBlueprintEvidence([profile],sources)).rejects.toMatchObject({status:422,evidenceRepairs:expect.any(Array)});
  expect(ask).toHaveBeenCalledTimes(1);
});

it('meminta bukti yang hilang tanpa mengubah profil yang sudah lolos',async()=>{
  const valid={...profile,name:'Sudah lolos',rules:[profile.rules[0]]};
  const missing={...profile,name:'Perlu bukti',rules:[{...profile.rules[1],evidence:[]}]};
  ask.mockResolvedValue({items:[{profileIndex:1,ruleIndex:0,sourceIds:[2],instruction:'JANGAN TERAPKAN'}]});
  const result=await repairBlueprintEvidence([valid,missing],sources);
  expect(result.profiles[0]).toEqual(valid);
  expect(result.profiles[1]).toEqual({...missing,rules:[{...missing.rules[0],evidence:[correct]}]});
});

it('buildBlueprint memakai bukti hasil perbaikan dan menyimpan jejak sebelum/sesudah',async()=>{
  ask.mockImplementation(async(name:string)=>{
    if(name==='observe_examples')return {items:sources.map(source=>({id:source.id,quote:source.text,
      voice:'percakapan',relatability:'pengalaman',perspective:'pribadi',humor:'tidak wajib',rhythm:'bervariasi',expression:'biasa'}))};
    if(name==='synthesize_blueprint')return {profiles:[profile]};
    if(name==='repair_blueprint_evidence')return {items:[{profileIndex:0,ruleIndex:1,sourceIds:[2]}]};
    throw new Error('Unexpected call '+name);
  });
  const result=await buildBlueprint(sources,async()=>undefined);
  expect(result.evidenceRepairs?.[0].before).toEqual(profile.rules[1].evidence);
  expect(result.evidenceRepairs?.[0].after).toEqual([correct]);
  expect(result.profiles[0].rules[0]).toEqual(profile.rules[0]);
  expect(()=>verifyProfiles(result.profiles,sources)).not.toThrow();
});

it('buildBlueprint tidak mengizinkan perbaikan mengambil bukti dari contoh held-out',async()=>{
  const examples=[...sources,{id:3,revision:1,text:'Kulkas menunggu makanan yang tidak kunjung kubeli.'},
    {id:4,revision:1,text:'Kereta penuh sebelum tiba di stasiunku.'},
    {id:5,revision:1,text:'Tabungan cuti habis sebelum koper dibuka.'}];
  ask.mockImplementation(async(name:string,_instructions:string,payload:unknown)=>{
    if(name==='observe_examples')return {items:(payload as Example[]).map(source=>({id:source.id,quote:source.text,
      voice:'percakapan',relatability:'pengalaman',perspective:'pribadi',humor:'tidak wajib',rhythm:'bervariasi',expression:'biasa'}))};
    if(name==='synthesize_blueprint')return {profiles:[profile]};
    if(name==='repair_blueprint_evidence')return {items:[{profileIndex:0,ruleIndex:1,sourceIds:[5]}]};
    throw new Error('Unexpected call '+name);
  });
  await expect(buildBlueprint(examples,async()=>undefined)).rejects.toMatchObject({status:422});
  const calls=ask.mock.calls.filter(call=>call[0]==='repair_blueprint_evidence');
  expect(calls).toHaveLength(1);
  expect((calls[0][2] as {sources:Example[]}).sources.map(source=>source.id)).toEqual([1,2,3,4]);
  expect(ask.mock.calls.some(call=>call[0]==='validate_blueprint')).toBe(false);
});

it('memasang teks asli utuh dan revisi kanonis setelah penggalan tidak berurutan dengan emoji gagal',async()=>{
  const source={id:7,revision:4,text:'BELAJAR GAMBAR TIAP SORE\nKadang pensilnya duluan istirahat 😴😴'};
  const broken={id:7,revision:1,quote:'TIAP SORE😴😴'};
  const original={...profile,rules:[profile.rules[0],{...profile.rules[1],evidence:[broken]}]};
  const training=[...sources,source];
  const before=structuredClone(original);
  expect(source.text.includes(broken.quote)).toBe(false);
  ask.mockResolvedValue({items:[{profileIndex:0,ruleIndex:1,sourceIds:[7]}]});
  const result=await repairBlueprintEvidence([original],training);
  const canonical={id:7,revision:4,quote:source.text};
  expect(result.profiles).toEqual([{...original,rules:[original.rules[0],{...original.rules[1],evidence:[canonical]}]}]);
  expect(result.evidenceRepairs).toEqual([{profileIndex:0,ruleIndex:1,before:[broken],after:[canonical]}]);
  expect(original).toEqual(before);
  expect(ask).toHaveBeenCalledTimes(1);
  expect(()=>verifyProfiles(result.profiles,training)).not.toThrow();
});

it('mengabaikan kutipan atau revisi buatan respons dan mempertahankan setiap sumber terpilih yang unik',async()=>{
  ask.mockResolvedValue({items:[{profileIndex:0,ruleIndex:1,sourceIds:[2,1],
    evidence:[{id:2,revision:99,quote:'Teks yang dikarang'}]}]});
  const result=await repairBlueprintEvidence([profile],sources);
  expect(result.profiles[0].rules[1].evidence).toEqual([correct,{id:1,revision:2,quote:sources[0].text}]);
  expect(result.profiles[0].rules[0]).toEqual(profile.rules[0]);
  expect(()=>verifyProfiles(result.profiles,sources)).not.toThrow();
});

it('menolak ID sumber pelatihan ambigu sebelum meminta perbaikan',async()=>{
  await expect(repairBlueprintEvidence([profile],[...sources,{...sources[1],revision:2}])).rejects.toMatchObject({status:422});
  expect(ask).not.toHaveBeenCalled();
});
