import { afterEach, expect, it } from 'vitest';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { budgetedFetch, DurableBudget, reservationFor } from '../../scripts/eval-style/budget';
import { evaluationGate, EVALUATION_METHOD, type BatchEvaluation } from '../../scripts/eval-style/gate';
import { AUDIT_POLICY } from '../../scripts/eval-style/consensus';
import { evaluatedRow } from '../fixtures/consensus-evaluation';

const dirs: string[] = [];
const cleanup: DurableBudget[] = [];
function session(cap = 10) {
  const dir = mkdtempSync(join(tmpdir(), 'utas-eval-budget-')); dirs.push(dir);
  const budget = new DurableBudget(join(dir, 'usage.ndjson'), join(dir, 'run.lock'), cap); cleanup.push(budget);
  return { dir, budget };
}
const body = { model: 'gpt-6-luna', instructions: 'Tulis', input: 'topik', max_output_tokens: 8192 };
afterEach(() => { cleanup.splice(0).forEach(budget => budget.close()); dirs.splice(0).forEach(dir => {
  if (resolve(dirname(dir)) !== resolve(tmpdir()) || !basename(dir).startsWith('utas-eval-budget-')) throw new Error('Unexpected temporary cleanup target');
  rmSync(dir, { recursive: true, force: true });
}); });

it('persists a reservation before sending and refunds only measured unused allowance', async () => {
  const { budget } = session();
  const fetch = budgetedFetch(async () => {
    expect(readFileSync(budget.ledger, 'utf8')).toContain('"kind":"reserve"');
    expect(budget.pendingRequests).toBe(1);
    return Response.json({ usage: { input_tokens: 100, output_tokens: 20 }, id: 'response' });
  }, budget);
  await fetch('https://api.openai.com/v1/responses', { method: 'POST', body: JSON.stringify(body) });
  expect(budget.pendingRequests).toBe(0);
  expect(budget.accountedUpperUsd).toBeCloseTo((100 * 0.125 + 20 * 0.5) / 1e6);
});
it('refuses spending before fetch when the request cannot fit in the remaining cap', async () => {
  const { budget } = session(0.001);
  let sent = false;
  await expect(budgetedFetch(async () => { sent = true; return Response.json({}); }, budget)(
    'https://api.openai.com/v1/responses', { method: 'POST', body: JSON.stringify(body) })).rejects.toThrow(/guard/);
  expect(sent).toBe(false);
  expect(budget.requests).toBe(0);
});
it('retains worst-case charges for timeouts and missing usage, including after restart', async () => {
  const { dir, budget } = session();
  const ceiling = reservationFor('/v1/responses', body).usd;
  await expect(budgetedFetch(async () => { throw new Error('timeout'); }, budget)(
    'https://api.openai.com/v1/responses', { method: 'POST', body: JSON.stringify(body) })).rejects.toThrow('timeout');
  expect(budget.accountedUpperUsd).toBe(ceiling);
  const pending = budget.reserve('/v1/responses', body);
  expect(pending.usd).toBe(ceiling);
  budget.close();
  const resumed = new DurableBudget(join(dir, 'usage.ndjson'), join(dir, 'run.lock')); cleanup.push(resumed);
  expect(resumed.accountedUpperUsd).toBe(ceiling * 2);
  expect(resumed.pendingRequests).toBe(1);
});
it('blocks concurrent evaluators and does not silently discard an interrupted reservation', () => {
  const { dir, budget } = session();
  budget.reserve('/v1/responses', body);
  expect(() => new DurableBudget(join(dir, 'usage.ndjson'), join(dir, 'run.lock'))).toThrow(/lock exists/);
  budget.close();
  writeFileSync(join(dir, 'usage.ndjson'), readFileSync(join(dir, 'usage.ndjson'), 'utf8') + '{"kind":"settle"');
  const resumed = new DurableBudget(join(dir, 'usage.ndjson'), join(dir, 'run.lock')); cleanup.push(resumed);
  expect(resumed.pendingRequests).toBe(1);
  expect(resumed.accountedUpperUsd).toBe(reservationFor('/v1/responses', body).usd);
  resumed.reserve('/v1/responses', body);
  resumed.close();
  const twiceResumed = new DurableBudget(join(dir, 'usage.ndjson'), join(dir, 'run.lock')); cleanup.push(twiceResumed);
  expect(twiceResumed.pendingRequests).toBe(2);
});
it('rejects unpriced models and hidden/multimodal context, and accounts for long-context premium', () => {
  expect(() => reservationFor('/v1/responses', { ...body, model: 'another-model' })).toThrow(/price entry/);
  expect(() => reservationFor('/v1/responses', { ...body, previous_response_id: 'prior' })).toThrow(/standalone/);
  const long = reservationFor('/v1/responses', { ...body, input: 'x'.repeat(300_000) });
  expect(long.usd).toBeCloseTo((long.inputTokenCeiling * 0.125 * 2 + 8192 * 0.5 * 1.5) / 1e6);
});
it('requires all 100 declared prompts and all 25 drafts in at least 70 final-code batches', () => {
  const prompts = Array.from({ length: 100 }, (_, i) => 'Prompt ' + i);
  const batches: BatchEvaluation[] = prompts.map((topic, promptIndex) => ({ topic, promptIndex, sourceHash: 'current', batchId: promptIndex + 1,
    evaluationMethod: EVALUATION_METHOD, nativePipelineOnly: true, auditPolicy: AUDIT_POLICY, attempt: 0, auditComplete: true,
    auditCompletedUtc: '2026-12-02T00:00:00.000Z',
    nativeJob: { id: `job-${promptIndex}`, kind: 'generate', status: 'done', error: null, endedUtc: '2026-12-02T00:00:00.000Z' }, rows:
    Array.from({ length: 25 }, (_, i) => evaluatedRow(i + 1, `Text ${i}`, promptIndex < 70)) }));
  expect(evaluationGate(batches, 'current', prompts).complete).toBe(true);
  expect(evaluationGate(batches.slice(0, 70), 'current', prompts).complete).toBe(false);
  batches[0].rows[0].passed = false;
  expect(evaluationGate(batches, 'current', prompts).complete).toBe(false);
  batches[0].rows[0].passed = true;
  batches[0].sourceHash = 'previous-code';
  expect(evaluationGate(batches, 'current', prompts).complete).toBe(false);
});
