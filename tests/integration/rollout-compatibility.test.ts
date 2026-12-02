import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { promisify } from 'node:util';
import { Client, Pool } from 'pg';
import { PgBoss } from 'pg-boss';
import { expect, it } from 'vitest';
import { cancelRollbackJobs } from '../../src/server/jobs/rollback-jobs';

const url=process.env.UTAS_TEST_DATABASE_URL;
const test=url?it:it.skip;
const reset=`TRUNCATE studio_jobs,embeddings,drafts,draft_archive,batches,blueprints,
  example_revisions,examples,style_libraries RESTART IDENTITY`;
const execute=promisify(execFile);

test('runner migrasi menerapkan protokol sebagai 0004 setelah 0003 tercatat tanpa mengubah pustaka atau snapshot',async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('Use a disposable test database');
  const name=`utas_style_protocol_${randomUUID().replaceAll('-','').slice(0,16)}_test`;
  if(!/^utas_style_protocol_[a-f0-9]{16}_test$/.test(name))throw new Error('Unexpected isolated database name');
  const admin=new Client({connectionString:url});
  const upgradeUrl=new URL(url!); upgradeUrl.pathname='/'+name;
  const client=new Client({connectionString:upgradeUrl.toString()});
  let created=false,connected=false;
  await admin.connect();
  try{
    await admin.query(`CREATE DATABASE ${name}`);created=true;
    await client.connect();connected=true;
    for(const file of (await readdir('drizzle')).filter(name=>name.endsWith('.sql')&&name<'0004').sort()){
      await client.query(await readFile('drizzle/'+file,'utf8'));
      await client.query('INSERT INTO studio_migrations(file) VALUES ($1)',[file]);
    }
    expect((await client.query(`SELECT 1 FROM information_schema.columns
      WHERE table_schema='public' AND table_name='studio_jobs' AND column_name='protocol_version'`)).rowCount).toBe(0);
    const library=(await client.query("INSERT INTO style_libraries(name) VALUES ('Gaya tetap') RETURNING id")).rows[0].id;
    const source=(await client.query('INSERT INTO examples(library_id) VALUES ($1) RETURNING id',[library])).rows[0].id;
    await client.query('INSERT INTO example_revisions VALUES ($1,1,$2,$2)',[source,'Sumber yang tetap tersimpan.']);
    const job=randomUUID();
    await client.query(`INSERT INTO studio_jobs(id,mode,kind,status,input,phase,library_id)
      VALUES ($1,'demo','analyze','done','{}','Selesai',$2)`,[job,library]);
    await client.query(`INSERT INTO blueprints(job_id,data,mode,library_id)
      VALUES ($1,'{"profiles":[],"sourceCount":1,"checks":[],"sources":[{"id":1,"revision":1,"text":"Sumber tersimpan."}]}','demo',$2)`,[job,library]);
    const batch=(await client.query(`INSERT INTO batches(topic,mode,version_id,profiles,blueprint,style_context)
      VALUES ('Topik tetap','demo',1,'["Gaya tetap"]','{}','{"libraryId":1,"name":"Gaya tetap","version":{"id":1}}') RETURNING id`)).rows[0].id;
    const snapshot=async()=>({
      libraries:(await client.query('SELECT * FROM style_libraries ORDER BY id')).rows,
      sources:(await client.query('SELECT * FROM examples JOIN example_revisions ON examples.id=example_revisions.example_id ORDER BY examples.id')).rows,
      blueprints:(await client.query('SELECT * FROM blueprints ORDER BY id')).rows,
      batches:(await client.query('SELECT * FROM batches ORDER BY id')).rows,
    });
    const before=await snapshot();
    const run=()=>execute(process.execPath,['--import','tsx','src/server/db/migrate.ts'],{
      env:{...process.env,DATABASE_URL:upgradeUrl.toString(),OPENAI_API_KEY:'',UTAS_MODE:'demo'},timeout:30_000,
    });
    const applied=await run();
    expect(applied.stdout).toContain('Migrasi 0004_style_job_protocol.sql selesai.');
    expect(applied.stdout).not.toContain('0003_style_libraries.sql');
    expect((await client.query('SELECT file FROM studio_migrations ORDER BY file')).rows.map(row=>row.file))
      .toContain('0004_style_job_protocol.sql');
    expect((await client.query('SELECT protocol_version FROM studio_jobs WHERE id=$1',[job])).rows[0].protocol_version).toBe(1);
    expect(await snapshot()).toEqual(before);
    await expect(client.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,input,phase)
      VALUES ($1,'demo','generate','queued',$2,'{}','Menunggu')`,[randomUUID(),batch])).rejects.toMatchObject({code:'23514'});
    expect((await run()).stdout).toBe('');
    expect(await snapshot()).toEqual(before);
  }finally{
    try{if(connected)await client.end();}
    finally{
      try{
        if(created&&/^utas_style_protocol_[a-f0-9]{16}_test$/.test(name))await admin.query(`DROP DATABASE ${name} WITH (FORCE)`);
      }finally{await admin.end();}
    }
  }
});

test('migrasi mempertahankan insert web lama tanpa membuat pustaka kosong atau mengubah job generate',async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('Use a disposable test database');
  const client=new Client({connectionString:url}); await client.connect();
  try{
    for(const file of (await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort())await client.query(await readFile('drizzle/'+file,'utf8'));
    await client.query(reset);
    await client.query(await readFile('drizzle/0003_style_libraries.sql','utf8'));
    expect((await client.query('SELECT count(*)::int AS n FROM style_libraries')).rows[0].n).toBe(0);
    const free=randomUUID();
    await client.query(`INSERT INTO studio_jobs(id,mode,kind,status,input,phase) VALUES ($1,'demo','generate','done','{}','Selesai')`,[free]);
    expect((await client.query('SELECT library_id FROM studio_jobs WHERE id=$1',[free])).rows[0].library_id).toBeNull();
    expect((await client.query('SELECT count(*)::int AS n FROM style_libraries')).rows[0].n).toBe(0);
    const source=(await client.query('INSERT INTO examples DEFAULT VALUES RETURNING id,library_id')).rows[0];
    await client.query('INSERT INTO example_revisions VALUES ($1,1,$2,$2)',[source.id,'Contoh dari web lama.']);
    const analysis=randomUUID();
    await client.query(`INSERT INTO studio_jobs(id,mode,kind,status,input,phase) VALUES ($1,'demo','analyze','done','{}','Selesai')`,[analysis]);
    await client.query(`INSERT INTO blueprints(job_id,data,mode) VALUES ($1,'{"profiles":[],"sourceCount":1,"checks":[]}','demo')`,[analysis]);
    const legacy=(await client.query("SELECT id FROM style_libraries WHERE name='Gaya sebelumnya'")).rows[0].id;
    expect(source.library_id).toBe(legacy);
    expect((await client.query('SELECT library_id FROM studio_jobs WHERE id=$1',[analysis])).rows[0].library_id).toBe(legacy);
    expect((await client.query('SELECT library_id FROM blueprints WHERE job_id=$1',[analysis])).rows[0].library_id).toBe(legacy);
    const named=(await client.query("INSERT INTO style_libraries(name) VALUES ('Pilihan baru') RETURNING id")).rows[0].id;
    expect((await client.query('INSERT INTO examples(library_id) VALUES ($1) RETURNING library_id',[named])).rows[0].library_id).toBe(named);
  }finally{await client.end();}
});

test('rollback membatalkan job gaya dan broker secara atomik sambil menjaga draf serta job bebas',async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('Use a disposable test database');
  const pool=new Pool({connectionString:url});
  const boss=new PgBoss({connectionString:url,supervise:false,schedule:false});
  const styled=randomUUID(),free=randomUUID(),live=randomUUID();
  const fixtureIds=[styled,free,live];
  try{
    await boss.start(); await boss.createQueue('utas-studio-demo'); await boss.createQueue('utas-studio-live');
    for(const file of (await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort())await pool.query(await readFile('drizzle/'+file,'utf8'));
    await pool.query(reset);
    const batch=(await pool.query(`INSERT INTO batches(topic,mode,version_id,profiles,blueprint,style_context)
      VALUES ('Topik uji','demo',0,'[]','{}','{"name":"Gaya pilihan"}') RETURNING id`)).rows[0].id;
    await pool.query(`INSERT INTO drafts VALUES ($1,1,'Gaya pilihan','Ide','','Draf yang sudah lolos.','{}')`,[batch]);
    await pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,input,phase,queued_at,protocol_version)
      VALUES ($1,'demo','generate','working',$2,'{}','Memeriksa',now(),2)`,[styled,batch]);
    await boss.send('utas-studio-demo',{id:styled},{id:styled});
    const failingBoss={cancel:async (...args:Parameters<PgBoss['cancel']>)=>{
      await boss.cancel(...args); throw new Error('Failure after real broker cancellation');
    }} as unknown as PgBoss;
    await expect(cancelRollbackJobs(pool,failingBoss,'demo')).rejects.toThrow('after real broker');
    expect((await boss.getJobById('utas-studio-demo',styled))?.state).toBe('created');
    expect((await pool.query('SELECT status FROM studio_jobs WHERE id=$1',[styled])).rows[0].status).toBe('working');
    expect(await cancelRollbackJobs(pool,boss,'demo')).toBe(1);
    expect((await boss.getJobById('utas-studio-demo',styled))?.state).toBe('cancelled');
    const failed=(await pool.query('SELECT status,error FROM studio_jobs WHERE id=$1',[styled])).rows[0];
    expect(failed.status).toBe('failed'); expect(failed.error).toContain('tersimpan tetap aman');
    expect((await pool.query('SELECT text FROM drafts WHERE batch_id=$1',[batch])).rows).toEqual([{text:'Draf yang sudah lolos.'}]);
    await pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,input,phase,queued_at)
      VALUES ($1,'demo','generate','queued','{}','Menunggu',now())`,[free]);
    await boss.send('utas-studio-demo',{id:free},{id:free});
    expect(await cancelRollbackJobs(pool,boss,'demo')).toBe(0);
    expect((await pool.query('SELECT status FROM studio_jobs WHERE id=$1',[free])).rows[0].status).toBe('queued');
    expect((await boss.getJobById('utas-studio-demo',free))?.state).toBe('created');
    await pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,input,phase,queued_at,protocol_version)
      VALUES ($1,'live','replace','queued',$2,'{}','Menunggu',now(),2)`,[live,batch]);
    await boss.send('utas-studio-live',{id:live},{id:live});
    expect(await cancelRollbackJobs(pool,boss,'demo')).toBe(0);
    expect((await pool.query('SELECT status FROM studio_jobs WHERE id=$1',[live])).rows[0].status).toBe('queued');
  }finally{
    // Even a failed assertion must leave app and broker fixtures terminal.
    // Cancelling only pg-boss while leaving queued_at NULL would make the next
    // worker try to redispatch the same UUID and receive a null delivery.
    const cancellations=await Promise.allSettled([
      boss.cancel('utas-studio-demo',[styled,free]),boss.cancel('utas-studio-live',live),
    ]);
    try{
      await pool.query(`UPDATE studio_jobs SET status='failed',phase='Fixture selesai',error='Fixture pengujian selesai.'
        WHERE id=ANY($1::uuid[]) AND status IN ('queued','working')`,[fixtureIds]);
    }finally{
      try{await boss.stop({graceful:false});}finally{await pool.end();}
    }
    const failed=cancellations.filter(result=>result.status==='rejected');
    if(failed.length)throw new AggregateError(failed.map(result=>result.reason),'Broker fixture cleanup failed');
  }
});

test('setelah pembatalan rollback web lama tidak dapat mengantrekan ulang batch gaya tetapi job bebas tetap dapat dipakai',async()=>{
  if(!new URL(url!).pathname.endsWith('_test'))throw new Error('Use a disposable test database');
  const pool=new Pool({connectionString:url});
  const boss=new PgBoss({connectionString:url,supervise:false,schedule:false});
  const pending=randomUUID();
  const fixtureIds=[pending];
  try{
    await boss.start(); await boss.createQueue('utas-studio-demo');
    for(const file of (await readdir('drizzle')).filter(name=>name.endsWith('.sql')).sort())await pool.query(await readFile('drizzle/'+file,'utf8'));
    await pool.query(reset);
    const batch=(await pool.query(`INSERT INTO batches(topic,mode,version_id,profiles,blueprint,target_count,style_context)
      VALUES ('Topik uji','demo',31,'["Gaya pilihan"]','{}',2,'{"name":"Gaya pilihan","version":{"id":31}}') RETURNING id`)).rows[0].id;
    await pool.query(`INSERT INTO drafts VALUES ($1,1,'Gaya pilihan','Ide','','Draf gaya tersimpan.','{"generation":"reference-style"}')`,[batch]);
    await pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,input,phase,queued_at,protocol_version)
      VALUES ($1,'demo','generate','queued',$2,'{}','Menunggu',now(),2)`,[pending,batch]);
    await boss.send('utas-studio-demo',{id:pending},{id:pending});
    expect(await cancelRollbackJobs(pool,boss,'demo')).toBe(1);
    expect((await boss.getJobById('utas-studio-demo',pending))?.state).toBe('cancelled');
    const savedJobs=(await pool.query('SELECT * FROM studio_jobs ORDER BY id')).rows;
    const savedDrafts=(await pool.query('SELECT * FROM drafts WHERE batch_id=$1 ORDER BY slot',[batch])).rows;
    const savedBatch=(await pool.query('SELECT style_context,target_count FROM batches WHERE id=$1',[batch])).rows;
    for(const kind of ['replace','generate']){
      const obsolete=randomUUID();
      // The pre-style web omits protocol_version. Its database default must
      // identify it even after the one-time cancellation snapshot has passed.
      await expect(pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,slot,input,phase)
        VALUES ($1,'demo',$2,'queued',$3,$4,'{}','Menunggu')`,[obsolete,kind,batch,kind==='replace'?1:null]))
        .rejects.toMatchObject({code:'23514'});
      expect((await pool.query('SELECT * FROM studio_jobs ORDER BY id')).rows).toEqual(savedJobs);
      expect((await pool.query('SELECT * FROM drafts WHERE batch_id=$1 ORDER BY slot',[batch])).rows).toEqual(savedDrafts);
      expect((await pool.query('SELECT style_context,target_count FROM batches WHERE id=$1',[batch])).rows).toEqual(savedBatch);
      expect(await boss.getJobById('utas-studio-demo',obsolete)).toBeNull();
    }
    for(const kind of ['replace','generate']){
      const capable=randomUUID(); fixtureIds.push(capable);
      const inserted=await pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,slot,input,phase,protocol_version)
        VALUES ($1,'demo',$2,'queued',$3,$4,'{}','Menunggu',2) RETURNING protocol_version`,[capable,kind,batch,kind==='replace'?1:null]);
      expect(inserted.rows[0].protocol_version).toBe(2);
      await pool.query("UPDATE studio_jobs SET status='failed' WHERE id=$1",[capable]);
    }
    const freeBatch=(await pool.query(`INSERT INTO batches(topic,mode,version_id,profiles,blueprint,target_count)
      VALUES ('Topik bebas','demo',0,'["Kreatif bebas"]','{}',2) RETURNING id`)).rows[0].id;
    for(const kind of ['replace','generate']){
      const legacyFree=randomUUID(); fixtureIds.push(legacyFree);
      const inserted=await pool.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,slot,input,phase)
        VALUES ($1,'demo',$2,'queued',$3,$4,'{}','Menunggu') RETURNING protocol_version`,[legacyFree,kind,freeBatch,kind==='replace'?1:null]);
      expect(inserted.rows[0].protocol_version).toBe(1);
      await pool.query("UPDATE studio_jobs SET status='failed' WHERE id=$1",[legacyFree]);
    }
    expect((await pool.query('SELECT * FROM drafts WHERE batch_id=$1 ORDER BY slot',[batch])).rows).toEqual(savedDrafts);
    expect((await pool.query('SELECT style_context,target_count FROM batches WHERE id=$1',[batch])).rows).toEqual(savedBatch);
  }finally{
    try{
      await boss.cancel('utas-studio-demo',pending);
      await pool.query(`UPDATE studio_jobs SET status='failed',phase='Fixture selesai',error='Fixture pengujian selesai.'
        WHERE id=ANY($1::uuid[]) AND status IN ('queued','working')`,[fixtureIds]);
    }finally{
      try{await boss.stop({graceful:false});}finally{await pool.end();}
    }
  }
});
