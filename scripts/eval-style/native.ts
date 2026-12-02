import { appendFileSync, closeSync, fsyncSync, openSync, truncateSync, writeFileSync } from 'node:fs';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { EVALUATION_METHOD, isNativeReport, type BatchEvaluation } from './gate';
import { writeJsonAtomic } from './orchestration';
import { AUDIT_POLICY } from './consensus';

export function nativeJobAction(job: { kind: string; status: string }, recovering: boolean) {
  if (job.kind !== 'generate') throw new Error('Only the original native generation job may produce an evaluated batch.');
  if (job.status === 'done' || job.status === 'failed') return 'audit' as const;
  if (job.status !== 'queued' && job.status !== 'working') throw new Error('Unknown native generation status.');
  return recovering ? 'recover' as const : 'run' as const;
}

export function requireNativeEpoch(value: { evaluationMethod?: unknown; nativePipelineOnly?: unknown; auditPolicy?: unknown }) {
  if (value.evaluationMethod !== EVALUATION_METHOD || value.nativePipelineOnly !== true || JSON.stringify(value.auditPolicy) !== JSON.stringify(AUDIT_POLICY)) {
    throw new Error('Assisted or unmarked historical evaluation epochs cannot resume as native-output-only runs.');
  }
}

export function assertNativeOutputUnchanged(report: Omit<BatchEvaluation, 'rows'> & { rows: { slot: number; text: string }[] },
  batchId: number, job: { id: string; status: string }, drafts: { slot: number; text: string }[]) {
  if (report.batchId !== batchId || report.nativeJob.id !== job.id || report.nativeJob.status !== job.status ||
      drafts.length !== report.rows.length || drafts.some(draft => report.rows.find(row => row.slot === draft.slot)?.text !== draft.text)) {
    throw new Error('Native output changed after its first complete independent audit.');
  }
}

/** One committed independent audit per prompt. Later calls cannot improve its result. */
export class NativeAuditStore<T extends BatchEvaluation & { ownerHash: string }> {
  private reports = new Map<number, T>();
  private readonly ledger: string;
  constructor(private readonly directory: string, private readonly expected: { sourceHash: string; ownerHash: string; topics: string[] }) {
    this.ledger = resolve(directory, 'audit-attempts.ndjson');
  }

  private validate(report: unknown): asserts report is T {
    if (!isNativeReport(report) || report.sourceHash !== this.expected.sourceHash ||
        (report as T).ownerHash !== this.expected.ownerHash || report.topic !== this.expected.topics[report.promptIndex] ||
        report.rows.some(row => typeof (row as { text?: unknown }).text !== 'string')) {
      throw new Error('Native audit does not match this source, owner inputs, method, or declared prompt.');
    }
  }

  async load() {
    await mkdir(resolve(this.directory, 'native'), { recursive: true });
    let text = '';
    try { text = await readFile(this.ledger, 'utf8'); }
    catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error; }
    const lines = text.split('\n');
    if (lines.at(-1)) {
      // Preserve an interrupted append as evidence; it was never a complete audit.
      writeFileSync(this.ledger + `.partial-${Date.now()}`, lines.pop()!, { mode: 0o600 });
      truncateSync(this.ledger, Buffer.byteLength(text.slice(0, text.lastIndexOf('\n') + 1), 'utf8'));
    }
    for (const line of lines.filter(Boolean)) {
      const report: unknown = JSON.parse(line); this.validate(report);
      const first = this.reports.get(report.promptIndex);
      if (first && JSON.stringify(first) !== JSON.stringify(report)) throw new Error('Conflicting repeated native audits were preserved; they cannot count as a fresh first attempt.');
      if (!first) this.reports.set(report.promptIndex, report);
    }
    for (const report of this.reports.values()) await this.mirror(report);
  }

  get(index: number) { return this.reports.get(index); }

  private async mirror(report: T) {
    const name = `${String(report.promptIndex + 1).padStart(3, '0')}.json`;
    for (const file of [resolve(this.directory, 'native', name), resolve(this.directory, name)]) {
      try {
        const existing = JSON.parse(await readFile(file, 'utf8'));
        if (JSON.stringify(existing) !== JSON.stringify(report)) throw new Error('A saved first native audit was modified.');
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
        await writeJsonAtomic(file, report);
      }
    }
  }

  async save(report: T): Promise<T> {
    this.validate(report);
    const first = this.reports.get(report.promptIndex);
    if (first) { await this.mirror(first); return first; }
    const fd = openSync(this.ledger, 'a', 0o600);
    try { appendFileSync(fd, JSON.stringify(report) + '\n'); fsyncSync(fd); }
    finally { closeSync(fd); }
    this.reports.set(report.promptIndex, report);
    await this.mirror(report);
    return report;
  }
}
