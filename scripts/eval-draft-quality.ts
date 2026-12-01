/** Explicit paid local eval. Never included in npm test, CI, or VPS runner jobs. */
import { mkdir, readFile, readdir, writeFile, appendFile } from 'node:fs/promises';
import { appendFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve } from 'node:path';
import { Client } from 'pg';
import type { Draft, Job } from '../src/domain/types';

const topics = [
  'cari kerja susah', 'One Piece mau tamat', 'koki', 'merawat tanaman di apartemen',
  'belajar berenang saat dewasa', 'naik KRL pada jam sibuk', 'orang tua mendampingi anak belajar membaca',
  'usaha laundry musim hujan', 'latihan lari lima kilometer pertama', 'menabung untuk dana darurat',
  'merawat kucing yang susah minum', 'belajar bahasa Jepang dari nol', 'membuat roti sourdough di rumah',
  'antre layanan administrasi', 'memilih ban motor untuk musim hujan', 'pindah kos ke kota baru',
  'belajar bermain gitar dengan jari kaku', 'menjaga perpustakaan sekolah', 'petani cabai menghadapi cuaca berubah',
  'fotografer pernikahan mengejar momen', 'relawan membersihkan pantai', 'mengurangi sampah makanan di rumah',
  'menjadi penerjemah rapat daring', 'menjaga fokus saat kerja jarak jauh', 'membuat gim indie sendirian',
];
const args = process.argv.slice(2);
const option = (name: string, fallback: string) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const limit = Number(option('--limit', '25'));
const out = resolve(option('--out', 'test-results/free-draft-quality'));
if (!Number.isInteger(limit) || limit < 1 || limit > 25 || !out.startsWith(resolve('test-results') + '/'.replace('/', process.platform === 'win32' ? '\\' : '/'))) {
  throw new Error('Use 1–25 topics and a report directory under test-results.');
}
if (process.env.UTAS_MODE !== 'live' || !process.env.OPENAI_API_KEY?.startsWith('sk-') || process.env.OPENAI_MODEL !== 'gpt-6-luna') {
  throw new Error('Load the private live-test environment with the configured GPT-6 Luna model.');
}
const target = new URL(process.env.DATABASE_URL ?? '');
if (target.hostname !== '127.0.0.1' || target.port !== '55436' || !target.pathname.endsWith('_test')) {
  throw new Error('This eval requires the isolated loopback test database; production URLs are rejected.');
}
await mkdir(out, { recursive: true });
const hash = createHash('sha256');
async function hashSource(dir:string) {
  for(const entry of (await readdir(dir,{withFileTypes:true})).sort((a,b)=>a.name.localeCompare(b.name))){
    const path=`${dir}/${entry.name}`;
    if(entry.isDirectory())await hashSource(path);
    else if(/\.tsx?$/.test(entry.name))hash.update(path).update(await readFile(path));
  }
}
await hashSource('src');hash.update(await readFile('scripts/eval-draft-quality.ts'));
const sourceHash = hash.digest('hex');
if (!args.includes('--calibrate')) {
  // Set the application connection before importing config.ts (which reads env once).
  const admin=new Client({connectionString:target.toString()});await admin.connect();
  if(!(await admin.query("SELECT 1 FROM pg_database WHERE datname='utas_free625_test'")).rowCount)await admin.query('CREATE DATABASE utas_free625_test');
  await admin.end();target.pathname='/utas_free625_test';process.env.DATABASE_URL=target.toString();
}
const usageFile = resolve(out, 'api-usage.ndjson');
let estimatedUsd = 0, requests = 0;
try { for (const line of (await readFile(usageFile, 'utf8')).trim().split('\n').filter(Boolean)) {
  const previous = JSON.parse(line); estimatedUsd += previous.estimatedUsd ?? 0; requests++;
} } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.origin !== 'https://api.openai.com' || !['/v1/responses','/v1/embeddings'].includes(url.pathname)) throw new Error('Unexpected eval endpoint.');
  if (estimatedUsd + 0.03 > 5) throw new Error('Eval budget guard reached US$5; retain checkpoint and review usage.');
  const body = JSON.parse(String(init?.body));
  const response = await realFetch(input, init);
  const data = await response.clone().json().catch(() => null);
  const usage = data?.usage;
  const inputTokens = usage?.input_tokens ?? usage?.prompt_tokens ?? 0;
  const outputTokens = usage?.output_tokens ?? 0;
  const cached = usage?.input_tokens_details?.cached_tokens ?? 0;
  const cost = url.pathname.endsWith('/embeddings') ? inputTokens * 0.13 / 1e6
    : ((inputTokens - cached) * 0.10 + cached * 0.01 + outputTokens * 0.50) / 1e6;
  estimatedUsd += cost; requests++;
  await appendFile(usageFile, JSON.stringify({ utc:new Date().toISOString(), source:'openai-live', status:response.status,
    endpoint:url.pathname, task:body.text?.format?.name ?? 'embeddings', model:data?.model ?? body.model,
    responseId:data?.id ?? null, inputTokens, outputTokens, cachedInputTokens:cached, estimatedUsd:cost })+'\n');
  return response;
};
const { gradeRelevance, relevanceFailure } = await import('../src/server/ai/content-check');
const { freeWritingVersion, FREE_WRITING } = await import('../src/domain/free-writing');
const { checkDraft } = await import('../src/server/ai/draft-check');

async function calibrate() {
  const cases = [
    {topic:'cari kerja susah',expected:false,text:'Hari pertama belajar cari kerja susah. Langkah pertama cari ide. Langkah kedua cari camilan.'},
    {topic:'One Piece mau tamat',expected:false,text:'Akhirnya nyoba One Piece mau tamat. Uang bisa dicari. Struk ongkir entah ke mana.'},
    {topic:'koki',expected:false,text:'Catatan kecil soal koki. Kalender penuh, tapi selalu ada satu slot kosong buat panik.'},
    {topic:'cari kerja susah',expected:true,text:'HRD tolong normalisasi balikin berkas lamaran setelah interview offline. Kami ini jobseeker, modalnya terbatas. Kita ini lagi struggle nyari kerja buat dapet uang 😭'},
    {topic:'One Piece mau tamat',expected:true,text:'Membayangkan petualangan Luffy punya halaman terakhir membuatku sedih. Selama ini rasanya selalu ada pulau berikutnya untuk didatangi.'},
    {topic:'koki',expected:true,text:'Sebelum pesanan makan siang masuk, bahan sudah dipotong dan saus disiapkan. Persiapan itu membantu dapur melayani tamu saat restoran ramai.'},
    {topic:'cari kerja susah',expected:true,text:'Undangan wawancara datang pada jam kerjaku. Mencari kerja baru juga berarti menyiapkan cuti dari pekerjaan lama.'},
  ];
  const rows=[];
  for(const item of cases){
    const verdict=(await gradeRelevance(item.topic,[{slot:1,text:item.text,profile:FREE_WRITING,angle:'',device:''}])).get(1);
    const accepted=!relevanceFailure(item.text,verdict,item.topic);
    rows.push({...item,accepted,verdict});
    await writeFile(resolve(out,'calibration.json'),JSON.stringify({scope:'free-writing',rows},null,2));
    if(accepted!==item.expected)throw new Error('Relevance calibration failed: '+item.topic);
  }
  // Similar openings are not a rejection rule. These four substantively different posts are valid.
  const sameLead=[
    'Cari kerja susah: lowongan pemula meminta pengalaman tiga tahun.',
    'Cari kerja susah: ongkos datang ke wawancara mengambil uang makan hari ini.',
    'Cari kerja susah: CV sudah diunggah, tetapi formulir meminta seluruh riwayat diketik ulang.',
    'Cari kerja susah: surel penolakan tidak memberi penjelasan bagian mana yang perlu diperbaiki.',
  ].map((text,index)=>({slot:index+1,text,profile:FREE_WRITING,angle:'',device:''}));
  const verdicts=await gradeRelevance('cari kerja susah',sameLead);
  const accepted= sameLead.every(draft=>!relevanceFailure(draft.text,verdicts.get(draft.slot),'cari kerja susah'));
  await writeFile(resolve(out,'calibration.json'),JSON.stringify({scope:'free-writing',rows,similarOpeningsAllowed:accepted,verdicts:[...verdicts.values()]},null,2));
  if(!accepted)throw new Error('Valid free-form drafts were rejected.');
  console.log('Calibration passed: unrelated filler rejected; relevant complaints, reflections, information and similar openings allowed without a style rubric.');
}

await calibrate();
if (args.includes('--calibrate')) {
  console.log(JSON.stringify({requests,estimatedUsd})); globalThis.fetch=realFetch;
} else {
// A different database from regression fixtures prevents later mock tests from deleting this evidence.
const {pool}=await import('../src/server/db/client');
if((await pool.query('SELECT current_database() AS name')).rows[0].name!=='utas_free625_test')throw new Error('Live eval database isolation failed.');
const {generate}=await import('../src/server/ai/drafts');
const {getBatch}=await import('../src/server/db/batches');
const {enqueue,finish,progress}=await import('../src/server/db/jobs');
const manifest={startedUtc:new Date().toISOString(),source:'openai-live',scope:'free-writing',referenceStylesApplied:false,openingRulesApplied:false,sourceHash,model:process.env.OPENAI_MODEL,
  embeddingModel:process.env.OPENAI_EMBEDDING_MODEL,targetTopics:25,targetDrafts:625,topics};
const manifestPath=resolve(out,'manifest.json');
let priorManifest: {scope?:string;initialDraftCount?:number;startedUtc?:string}|undefined;
try{priorManifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if((error as NodeJS.ErrnoException).code!=='ENOENT')throw error;}
const results=[];
async function execute(job:Job) {
  const batch=await getBatch(job.batchId!);
  let lastProgress=-1;
  try {
    const previous=job.kind==='replace'?batch.drafts.find(draft=>draft.slot===job.slot)?.text:undefined;
    await generate(job,previous,async(phase,done,total)=>{
      await progress(job.id,phase,done,total);
      if(done!==undefined&&done%5===0&&done!==lastProgress){console.log(`  ${batch.topic}: ${done}/25 (${phase})`);lastProgress=done;}
    },event=>appendFileSync(resolve(out,'generation-events.ndjson'),JSON.stringify({sourceHash,topic:batch.topic,batchId:job.batchId,jobId:job.id,event})+'\n'));
    await finish(job.id);
  }catch(error){
    await appendFile(resolve(out,'generation-errors.ndjson'),JSON.stringify({sourceHash,topic:batch.topic,batchId:job.batchId,jobId:job.id,message:(error as Error).message})+'\n');
    await finish(job.id,undefined,(error as Error).message); throw error;
  }
}
try {
  for(const file of (await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort())await pool.query(await readFile(`drizzle/${file}`,'utf8'));
  const initialDraftCount=Number((await pool.query('SELECT count(*) AS count FROM drafts')).rows[0].count);
  if(!priorManifest&&initialDraftCount!==0)throw new Error('Fresh restart requires an empty new evaluation database.');
  if(priorManifest&&priorManifest.scope!=='free-writing')throw new Error('Constrained-run evidence cannot be reused.');
  await writeFile(manifestPath,JSON.stringify({...manifest,startedUtc:priorManifest?.startedUtc??manifest.startedUtc,
    initialDraftCount:priorManifest?.initialDraftCount??initialDraftCount,lastResumedUtc:new Date().toISOString()},null,2));
  for(let index=0;index<limit;index++){
    const topic=topics[index];console.log(`Topic ${index+1}/25: ${topic}`);
    const existing=await pool.query<{id:number}>('SELECT id FROM batches WHERE topic=$1 AND mode=$2 ORDER BY id DESC LIMIT 1',[topic,'live']);
    let batchId=existing.rows[0]?.id;
    if(!batchId){const job=await enqueue({kind:'generate',create:{topic,version:freeWritingVersion,profiles:[FREE_WRITING]}});batchId=job.batchId!;await execute(job);}
    else if((await getBatch(batchId)).drafts.length<25)await execute(await enqueue({kind:'generate',batchId}));
    let report;
    for(let attempt=0;attempt<4;attempt++){
      const batch=await getBatch(batchId);
      if(batch.drafts.length!==25)throw new Error(`Incomplete batch: ${topic}`);
      if(batch.drafts.some(draft=>(draft.assessment as {generation?:string}).generation!=='free'))throw new Error('Old constrained drafts cannot enter the new 625 count.');
      const drafts=batch.drafts as Draft[];
      const relevance=await gradeRelevance(topic,drafts);
      const rows=drafts.map(draft=>{
        const reasons=[relevanceFailure(draft.text,relevance.get(draft.slot),topic),checkDraft(draft.text)].filter(Boolean);
        return {topic,slot:draft.slot,text:draft.text,passed:!reasons.length,reasons,relevance:relevance.get(draft.slot)};
      });
      report={topic,batchId,source:'openai-live',sourceHash,attempt,rows,passed:rows.filter(row=>row.passed).length};
      await writeFile(resolve(out,`${String(index+1).padStart(2,'0')}.json`),JSON.stringify(report,null,2));
      await appendFile(resolve(out,'audit-attempts.ndjson'),JSON.stringify(report)+'\n');
      const failed=rows.filter(row=>!row.passed);
      if(!failed.length)break;
      if(attempt===3)throw new Error(`Batch audit still fails: ${topic}, slots ${failed.map(row=>row.slot).join(',')}`);
      console.log(`Repair ${topic}: slots ${failed.map(row=>row.slot).join(',')}`);
      const protectedRows=new Map(rows.filter(row=>row.passed).map(row=>[row.slot,row.text]));
      for(const row of failed){const previous=(await getBatch(batchId)).drafts.find(draft=>draft.slot===row.slot)!;
        await execute(await enqueue({kind:'replace',batchId,slot:row.slot,input:{previousText:previous.text}}));}
      for(const draft of (await getBatch(batchId)).drafts)if(protectedRows.has(draft.slot)&&protectedRows.get(draft.slot)!==draft.text)throw new Error('A passing slot changed during repair.');
    }
    results.push({topic,batchId,passed:report!.passed});
    await writeFile(resolve(out,'summary.json'),JSON.stringify({source:'openai-live',sourceHash,complete:results.length===25&&results.every(row=>row.passed===25),
      batches:results,passed:results.reduce((total,row)=>total+row.passed,0),requests,estimatedUsd},null,2));
    console.log(`PASS ${topic}: ${report!.passed}/25; cumulative ${results.length*25}/625; estimated USD ${estimatedUsd.toFixed(4)}`);
  }
} finally {await pool.end();globalThis.fetch=realFetch;}
}
