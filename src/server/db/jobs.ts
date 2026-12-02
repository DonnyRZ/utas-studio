import { randomUUID } from 'node:crypto';
import { TARGET, type Blueprint, type Example, type Job, type Version, type StyleContext } from '../../domain/types';
import { mode } from '../config';
import { Problem } from '../errors';
import { pool } from './client';

type JobInput = { examples?: Example[]; previousText?: string };
type JobRow = Job & { input: JobInput; queued_at: Date | null };
const columns = 'id,kind,status,batch_id AS "batchId",library_id AS "libraryId",slot,phase,completed,total,error,result,input,queued_at';
const publicJob = ({ input: _input, queued_at: _queued, ...job }: JobRow): Job => job;

export async function getJob(id: string) {
  const { rows: [job] } = await pool.query<JobRow>(
    `SELECT ${columns} FROM studio_jobs WHERE id=$1 AND mode=$2`, [id, mode]);
  if (!job) throw new Problem(404, 'Pekerjaan tidak ditemukan.');
  return job;
}
export async function readJob(id: string) { return publicJob(await getJob(id)); }

export async function latestJob(filter: 'running' | 'analysis', libraryId?: number) {
  const condition = filter === 'running' ? "status IN ('queued','working')" : "kind='analyze'";
  const { rows: [job] } = await pool.query<JobRow>(
    `SELECT ${columns} FROM studio_jobs WHERE mode=$1 AND ${condition}
      ${filter === 'analysis' ? 'AND library_id IS NOT DISTINCT FROM $2' : ''} ORDER BY created_at DESC LIMIT 1`,
    filter === 'analysis' ? [mode, libraryId ?? null] : [mode]);
  return job ? publicJob(job) : null;
}

type QueueOptions = {
  kind: Job['kind']; batchId?: number; slot?: number; input?: JobInput; libraryId?: number;
  create?: { topic: string; count?: number; version: Version; profiles: string[]; styleContext?: StyleContext };
};
export async function enqueue(options: QueueOptions) {
  const { kind, slot, input, create } = options;
  const client = await pool.connect();
  const id = randomUUID();
  try {
    await client.query('BEGIN');
    let batchId = options.batchId ?? null;
    if (create) {
      const { topic, count = TARGET, version, profiles, styleContext } = create;
      if (!Number.isInteger(count) || count < 1 || count > TARGET) throw new Problem(400, 'Jumlah utas harus 1 sampai 25.');
      const { rows: [batch] } = await client.query<{ id: number }>(
        'INSERT INTO batches(topic,mode,version_id,profiles,blueprint,target_count,style_context) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id',
        [topic, mode, version.id, JSON.stringify(profiles), JSON.stringify(version.blueprint), count, styleContext ? JSON.stringify(styleContext) : null]);
      batchId = batch.id;
    }
    if (batchId && !create) {
      const { rows: [batch] } = await client.query<{ target_count: number }>('SELECT target_count FROM batches WHERE id=$1 AND mode=$2 FOR UPDATE', [batchId, mode]);
      if (!batch) throw new Problem(404, 'Batch tidak ditemukan.');
      if (kind === 'generate' && (await client.query('SELECT 1 FROM drafts WHERE batch_id=$1', [batchId])).rowCount! >= batch.target_count) {
        throw new Problem(409, 'Batch sudah lengkap.');
      }
    }
    await client.query(`INSERT INTO studio_jobs(id,mode,kind,status,batch_id,slot,input,phase,library_id,protocol_version)
      VALUES ($1,$2,$3,'queued',$4,$5,$6,'Menunggu worker',$7,2)`,
    [id, mode, kind, batchId, slot ?? null, JSON.stringify(input ?? {}), options.libraryId ?? create?.styleContext?.libraryId ?? null]);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    if ((error as { code?: string }).code === '23505') throw new Problem(409, 'Ada proses yang sedang berjalan.');
    throw error;
  } finally { client.release(); }
  return readJob(id);
}

export function progress(id: string, phase: string, completed = 0, total: number | null = null) {
  return pool.query("UPDATE studio_jobs SET status='working', phase=$2,completed=$3,total=$4 WHERE id=$1",
    [id, phase, completed, total]);
}
export function finish(id: string, result?: Blueprint, error?: string) {
  return pool.query('UPDATE studio_jobs SET status=$2,phase=$3,result=$4,error=$5 WHERE id=$1',
    [id, error ? 'failed' : 'done', error ? 'Proses berhenti' : 'Selesai', result ? JSON.stringify(result) : null, error ?? null]);
}

export async function previewIsActive(id: string) {
  return Boolean((await pool.query('SELECT 1 FROM blueprints WHERE job_id=$1 AND mode=$2', [id, mode])).rowCount);
}
