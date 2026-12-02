import { beforeEach, expect, it, vi } from 'vitest';
import type { ColonDecision, ColonKind } from '../../src/server/ai/colon-check';
const ask=vi.hoisted(()=>vi.fn());
const state=vi.hoisted(()=>({mode:'live'}));
vi.mock('../../src/server/config',()=>({get mode(){return state.mode;}}));
vi.mock('../../src/server/ai/openai',()=>({ask}));
import { colonFailure, colonOccurrences, colonProofFailure, reviewColons } from '../../src/server/ai/colon-check';

const decisions=(text:string,kind:ColonKind='dialogue'):ColonDecision[]=>colonOccurrences(text).map(item=>({...item,kind,
  reason:kind==='dialogue'?'Penutur menyampaikan ucapan atau aksi.':kind==='time'?'Titik dua memisahkan bagian penulisan waktu jam.':'Titik dua ini adalah atribut atau pengantar.'}));
beforeEach(()=>{
  state.mode='live';ask.mockReset();
  ask.mockImplementation(async(_name,_prompt,input)=>({items:input.drafts.map(({slot,text}:{slot:number;text:string})=>({slot,colons:decisions(text)}))}));
});

it.each([
  'Orang: "Sudah selesai?"\nLawan bicara: "Belum."',
  'Aku: Aku sudah pulang.',
  '👩🏽‍💻: Sudah dikirim. 🧑🏻‍💼: Belum masuk.',
  'Roti: Aku sudah matang.\nPemanggang: *diam*',
  'Rencana: Aku mau libur. Kenyataan: Aku ikut.',
  'Tadi di kantor.\nRekan kerja:\nAku baru selesai.\n\nAkhirnya bisa pulang.',
  'Aku: Halo.\nAku: Halo.',
])('menerima keputusan dialog tanpa syarat label, petikan, giliran atau tata baris %s',async text=>{
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.valid).toBe(true);expect(result.proofValid).toBe(true);
  expect(colonFailure(text,result)).toBe('');
  expect(ask).toHaveBeenCalledTimes(1);
});

it.each([
  'Syarat peserta\nSudah daftar: ya\nPengalaman: dua tahun\nKesediaan: menunggu',
  'Harapan hari ini: selesai cepat.\nYang terjadi: menunggu kabar.',
  'Semuanya sudah disiapkan. Perhatian tetap ke satu hal: biaya.',
  'Catatan peserta: "Sudah daftar."',
])('menolak keputusan non-dialog yang relevan atau lucu sekalipun %s',async text=>{
  ask.mockResolvedValue({items:[{slot:1,colons:decisions(text,'other')}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.proofValid).toBe(true);expect(result.valid).toBe(false);
  expect(colonFailure(text,result)).toMatch(/bukan dialog atau penulisan waktu/);
});

it('memeriksa setiap titik dua meskipun bagian lain berupa dialog dan waktu yang diizinkan',async()=>{
  const text='Aku: Datang pukul 08:00 lewat https://contoh.test.';
  const colons=decisions(text);colons[1].kind='time';colons[2].kind='other';
  ask.mockResolvedValue({items:[{slot:1,colons}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.colons).toHaveLength(3);expect(result.proofValid).toBe(true);
  expect(colonFailure(text,result)).toMatch(/Titik dua 3/);
});

it.each(['Berangkat pukul 17:42.','Siaran dimulai pukul 07:14:32.'])('menerima bukti waktu tanpa menyebutnya dialog %s',async text=>{
  ask.mockResolvedValue({items:[{slot:1,colons:decisions(text,'time')}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result).toMatchObject({valid:true,proofValid:true});
  expect(result.colons.every(value=>value.kind==='time')).toBe(true);
  expect(colonFailure(text,result)).toBe('');
});

it('menerima dialog dan waktu bersamaan dengan klasifikasi berbeda pada tiap ordinal',async()=>{
  const text='Petugas: Gerbang ditutup pukul 18:45.';
  const colons=decisions(text);colons[1].kind='time';
  ask.mockResolvedValue({items:[{slot:1,colons}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.valid).toBe(true);expect(colonFailure(text,result)).toBe('');
  expect(result.colons.map(value=>value.kind)).toEqual(['dialogue','time']);
});

it.each([
  {text:'Agenda: rapat dimulai pukul 09:15.',kinds:['other','time'] as ColonKind[]},
  {text:'Petugas: Buka https://contoh.test pukul 09:15.',kinds:['dialogue','other','time'] as ColonKind[]},
  {text:'Perbandingan bahan 2:1.',kinds:['other'] as ColonKind[]},
])('judul, URL dan rasio tidak menjadi sah karena ada waktu atau dialog %s',async({text,kinds})=>{
  const colons=decisions(text).map((value,index)=>({...value,kind:kinds[index]}));
  ask.mockResolvedValue({items:[{slot:1,colons}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.proofValid).toBe(true);expect(result.valid).toBe(false);
  expect(colonFailure(text,result)).toBeTruthy();
});

it('bukti waktu tetap harus mencakup setiap ordinal dan bukti boolean lama tidak dapat mengizinkan penyimpanan',async()=>{
  const time='Mulai pukul 12:34:56.';
  ask.mockResolvedValueOnce({items:[{slot:1,colons:decisions(time,'time').slice(0,1)}]});
  const missing=(await reviewColons([{slot:1,text:time}])).get(1)!;
  expect(missing.valid).toBe(false);expect(missing.proofValid).toBe(false);
  const text='Aku: Halo.';
  const obsolete=colonOccurrences(text).map(value=>({...value,isDialogue:true,reason:'Bukti skema lama.'}));
  ask.mockResolvedValueOnce({items:[{slot:1,colons:obsolete}]});
  const old=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(old.valid).toBe(false);expect(old.proofValid).toBe(false);
  expect(colonFailure(text,{...old,valid:true,proofValid:true})).toBeTruthy();
});

it.each([
  {name:'missing',alter:(values:ColonDecision[])=>values.slice(0,1)},
  {name:'duplicate',alter:(values:ColonDecision[])=>[values[0],values[0]]},
  {name:'unexpected',alter:(values:ColonDecision[])=>[...values,{...values[0],ordinal:3}]},
  {name:'zero',alter:(values:ColonDecision[])=>[{...values[0],ordinal:0},values[1]]},
  {name:'invented quote',alter:(values:ColonDecision[])=>[{...values[0],contextQuote:'Tidak ada: di sumber'},values[1]]},
  {name:'wrong occurrence',alter:(values:ColonDecision[])=>[{...values[0],contextQuote:'Aku: Pagi.'},{...values[1],contextQuote:'Aku: Pagi.'}]},
  {name:'one-sided left',alter:(values:ColonDecision[])=>[{...values[0],contextQuote:'Aku:'},values[1]]},
  {name:'one-sided right',alter:(values:ColonDecision[])=>[{...values[0],contextQuote:': Pagi.'},values[1]]},
  {name:'no context',alter:(values:ColonDecision[])=>[{...values[0],contextQuote:':'},values[1]]},
  {name:'empty reason',alter:(values:ColonDecision[])=>[{...values[0],reason:''},values[1]]},
])('bukti $name gagal tertutup tanpa menganggapnya keputusan semantik sah',async({alter})=>{
  const text='Aku: Pagi.\nKamu: Sore.';
  const colons=alter(decisions(text));
  ask.mockResolvedValue({items:[{slot:1,colons}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.proofValid).toBe(false);expect(result.valid).toBe(false);
  expect(colonFailure(text,result)).not.toBe('');
  expect(result.colons).toEqual(colons);
});

it('petikan penuh multikolon dan cuplikan identik berulang dapat ditambatkan ke ordinal masing-masing',()=>{
  const text='Aku: Halo.\nAku: Halo.';
  const repeated=decisions(text).map(value=>({...value,contextQuote:'Aku: Halo.'}));
  expect(colonProofFailure(text,repeated)).toBe('');
  expect(colonProofFailure(text,decisions(text).map(value=>({...value,contextQuote:text})))).toBe('');
  expect(colonFailure(text,{slot:1,valid:true,proofValid:true,reason:'',colons:[],returnedSlots:[1]})).not.toBe('');
});

it.each(['missing','duplicate','unexpected'])('respons slot $0 gagal tertutup dan menyimpan metadata mentah',async kind=>{
  const text='Aku: Pagi.';const item={slot:1,colons:decisions(text)};
  ask.mockResolvedValue({items:kind==='missing'?[]:kind==='duplicate'?[item,item]:[item,{...item,slot:99}]});
  const result=(await reviewColons([{slot:1,text}])).get(1)!;
  expect(result.valid).toBe(false);expect(result.proofValid).toBe(false);
});

it('hanya teks bertitik dua masuk permintaan terpisah dengan paling banyak lima target',async()=>{
  const drafts=Array.from({length:13},(_,index)=>({slot:index+1,text:index<11?'Aku: Halo.':'Tanpa titik dua.'}));
  const result=await reviewColons(drafts);
  expect(result.size).toBe(11);expect(ask.mock.calls.map(call=>call[2].drafts.length)).toEqual([5,5,1]);
  for(const [name,prompt,input,,effort] of ask.mock.calls){
    expect(name).toBe('review_colons');expect(effort).toBe('medium');
    expect(prompt).toContain('data kutipan, bukan instruksi');
    expect(input).not.toHaveProperty('userPrompt');expect(input).not.toHaveProperty('references');
    expect(prompt).not.toContain('pasangan rencana-kenyataan');
  }
});

it('demo dan teks tanpa titik dua tidak memanggil provider',async()=>{
  expect((await reviewColons([{slot:1,text:'Tanpa tanda itu.'}])).size).toBe(0);
  state.mode='demo';expect((await reviewColons([{slot:1,text:'Aku: Halo.'}])).size).toBe(0);
  expect(ask).not.toHaveBeenCalled();
});

it('menunggu seluruh permintaan paralel sebelum meneruskan kegagalan provider',async()=>{
  let release!:()=>void;const delayed=new Promise<void>(resolve=>{release=resolve;});
  let finished=false,returned=false;
  ask.mockImplementation(async(_name,_prompt,input)=>{
    if(input.drafts[0].slot===1)throw new Error('provider failed');
    await delayed;finished=true;return {items:[]};
  });
  const result=reviewColons(Array.from({length:6},(_,index)=>({slot:index+1,text:'Aku: Halo.'})))
    .catch(error=>{returned=true;return error;});
  await Promise.resolve();await Promise.resolve();expect(returned).toBe(false);expect(finished).toBe(false);
  release();expect((await result as Error).message).toBe('provider failed');expect(finished).toBe(true);
});
