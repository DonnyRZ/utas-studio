import { afterEach, expect, it } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { AsyncMutex, finishRecoveryFirst, runBounded, writeJsonAtomic } from '../../scripts/eval-style/orchestration';

const deferred = () => { let resolve!: () => void; const promise = new Promise<void>(done => { resolve = done; }); return { promise, resolve }; };
const tick = () => new Promise<void>(done => setTimeout(done, 0));
const dirs: string[] = [];
afterEach(async () => { for (const dir of dirs.splice(0)) {
  if (resolve(dirname(dir)) !== resolve(tmpdir()) || !basename(dir).startsWith('utas-eval-orchestration-')) throw new Error('Unexpected temporary cleanup target');
  await rm(dir, { recursive: true, force: true });
} });

it('overlaps audits while mutation jobs remain serial in FIFO order', async () => {
  const jobs = new AsyncMutex();
  const auditGate = deferred();
  let activeJobs = 0, maxJobs = 0, audits = 0, maxAudits = 0;
  const order: number[] = [];
  const running = runBounded([0, 1, 2], 3, async index => {
    await jobs.run(async () => { activeJobs++; maxJobs = Math.max(maxJobs, activeJobs); order.push(index); await tick(); activeJobs--; });
    audits++; maxAudits = Math.max(maxAudits, audits); await auditGate.promise; audits--;
  });
  for (let attempt = 0; attempt < 20 && audits < 3; attempt++) await tick();
  expect(maxJobs).toBe(1);
  expect(maxAudits).toBe(3);
  expect(order).toEqual([0, 1, 2]);
  auditGate.resolve(); await running;
});
it('settles every launched worker before reporting failure and does not start later topics', async () => {
  const delayed = deferred();
  const entered: number[] = [];
  let pendingFinished = false, stopped = false, returned = false;
  const running = runBounded([0, 1, 2, 3], 2, async index => {
    entered.push(index);
    if (index === 0) { await tick(); throw new Error('budget or provider failure'); }
    await delayed.promise; pendingFinished = true;
  }, () => stopped, () => { stopped = true; });
  const observed = running.catch(error => { returned = true; return error; });
  await tick(); await tick();
  expect(stopped).toBe(true);
  expect(returned).toBe(false);
  expect(entered).toEqual([0, 1]);
  delayed.resolve();
  expect((await observed as Error).message).toBe('budget or provider failure');
  expect(pendingFinished).toBe(true);
});
it('checks cancellation after waiting for the mutation lock before launching another job', async () => {
  const mutex = new AsyncMutex(), gate = deferred();
  let stopped = false, sent = false;
  const first = mutex.run(() => gate.promise);
  const second = mutex.run(async () => { sent = true; }, () => { if (stopped) throw new Error('stopped'); });
  const rejected = second.catch(error => error);
  stopped = true; gate.resolve(); await first;
  expect((await rejected as Error).message).toBe('stopped');
  expect(sent).toBe(false);
  await mutex.drain();
});
it('serializes atomic checkpoints and keeps all completed topic IDs', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'utas-eval-orchestration-')); dirs.push(dir);
  const file = join(dir, 'checkpoint.json'), writes = new AsyncMutex();
  const batches: Record<string, number> = {};
  await runBounded([0, 1, 2, 3, 4], 3, async index => {
    batches[index] = index + 10;
    await writes.run(() => writeJsonAtomic(file, { batches }));
  });
  await writes.drain();
  expect(JSON.parse(await readFile(file, 'utf8')).batches).toEqual({ 0: 10, 1: 11, 2: 12, 3: 13, 4: 14 });
});
it('finishes original recovery before fresh enqueues even when its pre-mutation source check is delayed', async () => {
  const sourceCheck = deferred(), originalEnds = deferred();
  const mutex = new AsyncMutex();
  const prepared: number[] = [], events: string[] = [];
  let activeOriginal = true;
  const evaluate = async (index: number) => {
    prepared.push(index);
    if (index === 1) await sourceCheck.promise;
    await mutex.run(async () => {
      if (index === 1) {
        events.push('original-recovered'); await originalEnds.promise;
        activeOriginal = false; events.push('original-ended');
      } else {
        expect(activeOriginal).toBe(false); events.push(`fresh-enqueue-${index}`);
      }
    });
  };
  const running = (async () => {
    const remaining = await finishRecoveryFirst([0, 1, 2], 1, evaluate);
    await runBounded(remaining, 3, evaluate);
  })();
  await tick();
  expect(prepared).toEqual([1]); expect(events).toEqual([]);
  sourceCheck.resolve(); await tick();
  expect(events).toEqual(['original-recovered']); expect(prepared).toEqual([1]);
  originalEnds.resolve(); await running;
  expect(events).toEqual(['original-recovered', 'original-ended', 'fresh-enqueue-0', 'fresh-enqueue-2']);
});
it('does not launch any fresh work when original recovery fails', async () => {
  const entered: number[] = [];
  const evaluate = async (index: number) => { entered.push(index); await tick(); throw new Error('recovery interrupted'); };
  const running = (async () => {
    const remaining = await finishRecoveryFirst([0, 1, 2], 1, evaluate);
    await runBounded(remaining, 3, evaluate);
  })();
  await expect(running).rejects.toThrow('recovery interrupted');
  expect(entered).toEqual([1]);
});
