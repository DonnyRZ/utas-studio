import { writeFile, rename, unlink } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';

/** FIFO gate for the production invariant of one active queued/working job. */
export class AsyncMutex {
  private tail = Promise.resolve();

  async run<T>(work: () => Promise<T>, checkStart: () => void = () => {}) {
    const previous = this.tail;
    let release!: () => void;
    this.tail = new Promise<void>(resolve => { release = resolve; });
    await previous;
    try { checkStart(); return await work(); }
    finally { release(); }
  }

  async drain() { await this.tail; }
}

/** Never returns while a launched worker still owns provider calls or writes. */
export async function runBounded<T>(items: T[], concurrency: number, work: (item: T) => Promise<void>,
  shouldStop: () => boolean = () => false, onError: (error: unknown) => void = () => {}) {
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > 3) throw new Error('Evaluation concurrency must be 1..3.');
  let next = 0;
  let failed = false;
  const errors: unknown[] = [];
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (!failed && !shouldStop() && next < items.length) {
      const index = next++;
      try { await work(items[index]); }
      catch (error) {
        failed = true; errors.push(error);
        try { onError(error); } catch (callbackError) { errors.push(callbackError); }
      }
    }
  });
  await Promise.allSettled(workers);
  if (errors.length) throw errors[0];
}

/** A retained active job must finish before any parallel task can even prepare. */
export async function finishRecoveryFirst<T>(items: T[], interrupted: T | undefined, work: (item: T) => Promise<void>) {
  if (interrupted === undefined) return [...items];
  if (items.filter(item => item === interrupted).length !== 1) throw new Error('Interrupted job must occur exactly once in the declared population.');
  await work(interrupted);
  return items.filter(item => item !== interrupted);
}

/** Write complete checkpoints atomically; readers never see a half-written JSON. */
export async function writeJsonAtomic(file: string, data: unknown) {
  const temporary = `${file}.tmp-${process.pid}-${randomUUID()}`;
  try {
    await writeFile(temporary, JSON.stringify(data, null, 2), { mode: 0o600, flag: 'wx' });
    await rename(temporary, file);
  } finally {
    await unlink(temporary).catch(error => { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; });
  }
}
