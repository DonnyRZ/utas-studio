import { readFile, readdir } from 'node:fs/promises';
import { expect, it, vi } from 'vitest';
import type { Batch, Job, LibraryDetail } from '../../src/domain/types';
import { openaiFixture } from './openai-fixture';
import { examples } from './drafts-fixture';

const url=process.env.UTAS_TEST_DATABASE_URL;
(url?it:it.skip)('gaya bernama terisolasi, dan batch tetap memakai sumber versi yang dipilih',async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('Use a disposable test database');
  process.env.DATABASE_URL=url; process.env.UTAS_MODE='live'; process.env.OPENAI_API_KEY='fixture-key';
  process.env.OPENAI_MODEL='fixture-generation'; process.env.OPENAI_EMBEDDING_MODEL='fixture-embedding';
  const {pool}=await import('../../src/server/db/client');
  try{
    for(const file of (await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort())await pool.query(await readFile('drizzle/'+file,'utf8'));
    await pool.query('TRUNCATE studio_jobs,embeddings,drafts,draft_archive,batches,blueprints,example_revisions,examples,style_libraries RESTART IDENTITY');
    const {GET,POST,PATCH}=await import('../../src/app/api/[...path]/route');
    const {perform}=await import('../../src/server/jobs/runner');
    const {getBatch}=await import('../../src/server/db/batches');
    const fake=openaiFixture(); fake.control.failSecondGroup=false; vi.stubGlobal('fetch',fake.fetch);
    const raw=async(path:string,value?:object,method:'GET'|'POST'|'PATCH'=value?'POST':'GET')=>({GET,POST,PATCH}[method])(
      new Request('http://localhost/api/'+path,{method,headers:{'Content-Type':'application/json'},body:value?JSON.stringify(value):undefined}),
      {params:Promise.resolve({path:path.split('/')})});
    const call=async<T>(path:string,value?:object,method?:'GET'|'POST'|'PATCH')=>{const res=await raw(path,value,method);const data=await res.json();expect(res.ok,data.error).toBe(true);return data as T;};
    const first=await call<LibraryDetail>('styles',{name:'Gaya A'});
    const second=await call<LibraryDetail>('styles',{name:'Gaya B'});
    const a=first.library.id,b=second.library.id;
    expect((await raw('examples',{items:['Must not disappear into an invisible library.']})).status).toBe(409);
    await call(`styles/${a}/examples`,{items:examples.slice(0,4)});
    await call(`styles/${b}/examples`,{items:['Referensi lain yang tetap terpisah.']});
    const detail=await call<LibraryDetail>(`styles/${a}`);
    const original=detail.examples[0];
    expect((await raw(`styles/${b}/examples/${original.id}`,{revision:original.revision,text:'Tidak boleh mengganti gaya lain.'},'PATCH')).status).toBe(404);
    expect((await raw('batches',{topic:'koki',count:3,libraryId:b})).status).toBe(409);
    const analysis=await call<Job>(`styles/${a}/analyze`,{}); await perform(analysis.id);
    const finished=await call<Job>(`jobs/${analysis.id}`); expect(finished.status,finished.error??'').toBe('done');
    expect((await raw(`styles/${b}/blueprint`,{jobId:analysis.id,profiles:finished.result!.profiles.map(p=>({name:p.name,instructions:p.rules.map(r=>r.instruction)}))})).status).toBe(409);
    await call(`styles/${a}/blueprint`,{jobId:analysis.id,profiles:finished.result!.profiles.map(p=>({name:p.name,instructions:p.rules.map(r=>r.instruction)}))});
    expect((await call<LibraryDetail>(`styles/${a}`)).library.ready).toBe(true);
    const counts=async()=>({
      jobs:(await pool.query('SELECT count(*)::int AS n FROM studio_jobs')).rows[0].n,
      batches:(await pool.query('SELECT count(*)::int AS n FROM batches')).rows[0].n,
    });
    const beforeMismatch=await counts();
    expect((await raw(`styles/${a}/batches`,{topic:'Jualan online',count:3,libraryId:b})).status).toBe(400);
    expect(await counts()).toEqual(beforeMismatch);
    const generation=await call<Job>(`styles/${a}/batches`,{topic:'Jualan online',count:3});
    await call(`styles/${a}/examples/${original.id}`,{revision:original.revision,text:'Teks baru setelah batch masuk antrean.'},'PATCH');
    await perform(generation.id);
    expect((await call<Job>(`jobs/${generation.id}`)).status).toBe('done');
    const batch=await getBatch(generation.batchId!);
    expect(batch.targetCount).toBe(3); expect(batch.drafts).toHaveLength(3);
    expect(batch.styleContext?.version.blueprint.sources?.[0]).toEqual(original);
    expect(JSON.stringify(fake.control.writerStyles)).toContain(original.text);
    expect(JSON.stringify(fake.control.writerStyles)).not.toContain('Teks baru setelah batch');
    const publicBatch=await call<Batch>(`batches/${batch.id}`);
    expect(publicBatch.profiles).toEqual(['Gaya A']);
    expect(publicBatch.styleLibraryId).toBe(a);
    expect((await call<Batch>(`styles/${a}/batches/${batch.id}`)).styleLibraryId).toBe(a);
    const beforeCrossLibrary=await counts();
    expect((await raw(`styles/${b}/batches/${batch.id}`)).status).toBe(404);
    expect((await raw(`styles/${b}/batches/${batch.id}/complete`,{})).status).toBe(404);
    expect((await raw(`styles/${b}/batches/${batch.id}/drafts/1/replace`,{})).status).toBe(404);
    expect((await raw(`styles/${b}/batches/${batch.id}/drafts/1`,{text:'Teks yang tidak boleh disimpan.',previous:batch.drafts[0].text},'PATCH')).status).toBe(404);
    expect(await counts()).toEqual(beforeCrossLibrary);
    expect((await getBatch(batch.id)).drafts).toEqual(batch.drafts);
    // Model an interrupted batch without altering the style snapshot or its accepted slots.
    await pool.query('DELETE FROM drafts WHERE batch_id=$1 AND slot=3',[batch.id]);
    const completion=await call<Job>(`styles/${a}/batches/${batch.id}/complete`,{});await perform(completion.id);
    expect((await call<Job>(`jobs/${completion.id}`)).status).toBe('done');
    const restored=await getBatch(batch.id);
    expect(restored.drafts).toHaveLength(3);
    expect(restored.drafts.slice(0,2)).toEqual(batch.drafts.slice(0,2));
    expect(restored.drafts[2].text).toBe(batch.drafts[2].text);
    expect(restored.styleContext).toEqual(batch.styleContext);
    const edited=await call<Batch>(`styles/${a}/batches/${batch.id}/drafts/1`,{text:'Toko buka, pesanan pertama belum datang.',previous:restored.drafts[0].text},'PATCH');
    expect(edited.styleLibraryId).toBe(a);
    expect(edited.drafts[0].text).toBe('Toko buka, pesanan pertama belum datang.');
    const beforeReplace=await getBatch(batch.id);
    fake.control.replace=true;
    const replacement=await call<Job>(`styles/${a}/batches/${batch.id}/drafts/1/replace`,{}); await perform(replacement.id);
    expect((await call<Job>(`jobs/${replacement.id}`)).status).toBe('done');
    const after=await getBatch(batch.id); expect(after.drafts.slice(1)).toEqual(beforeReplace.drafts.slice(1));
    expect(after.styleContext?.version.id).toBe(batch.styleContext?.version.id);
  }finally{vi.unstubAllGlobals();await pool.end();}
});
