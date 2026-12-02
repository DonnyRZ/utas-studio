import { appendFileSync, closeSync, existsSync, fsyncSync, openSync, readFileSync, truncateSync, unlinkSync, writeFileSync } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { hostname } from 'node:os';

export const PRICING = {
  checkedUtc: '2026-12-01', currency: 'USD', unit: 'per-million-tokens',
  generation: { model: 'gpt-6-luna', input: 0.10, cacheWrite: 0.125, cachedInput: 0.01, output: 0.50,
    source: 'https://developers.openai.com/api/docs/models/gpt-6-luna' },
  embedding: { model: 'text-embedding-3-large', input: 0.13,
    source: 'https://developers.openai.com/api/docs/models/text-embedding-3-large' },
} as const;

type Reservation = { kind: 'reserve'; id: string; usd: number; model: string; endpoint: string;
  task: string; payloadHash: string; inputTokenCeiling: number; outputTokenCeiling: number; utc: string };
type Settlement = { kind: 'settle'; id: string; usd: number; utc: string; status: number | 'network-error';
  usageKnown: boolean; inputTokens?: number; outputTokens?: number; responseId?: string; responseModel?: string };
type Entry = Reservation | Settlement;
export class BudgetExceeded extends Error {}

/** No discount is assumed. Unknown usage consumes the entire preflight reservation. */
export function reservationFor(endpoint: string, body: Record<string, unknown>) {
  const model = String(body.model ?? '');
  const embedding = endpoint === '/v1/embeddings';
  if (embedding ? model !== PRICING.embedding.model : model !== PRICING.generation.model) {
    throw new Error('Evaluation model has no verified price entry.');
  }
  if (body.tools || body.previous_response_id || body.conversation || body.background ||
      body.service_tier && body.service_tier !== 'default' || body.stream) {
    throw new Error('Budgeted evaluation supports standalone, standard-tier, non-streamed text calls only.');
  }
  if (embedding ? !Array.isArray(body.input) || body.input.some(value => typeof value !== 'string') : typeof body.input !== 'string') {
    throw new Error('Only text input is supported by the evaluation budget.');
  }
  const outputTokenCeiling = embedding ? 0 : Number(body.max_output_tokens);
  if (!embedding && (!Number.isInteger(outputTokenCeiling) || outputTokenCeiling < 1 || outputTokenCeiling > 128_000)) {
    throw new Error('Each text request needs a bounded max_output_tokens.');
  }
  // UTF-8 byte count bounds byte-BPE text tokens; an additional 4096 covers framing.
  // Count the entire JSON including the response schema, not just body.input.
  const serialized = JSON.stringify(embedding ? body : { ...body, service_tier: body.service_tier ?? 'default' });
  const inputTokenCeiling = Buffer.byteLength(serialized, 'utf8') + 4096;
  const longContext = !embedding && inputTokenCeiling > 272_000;
  const usd = embedding ? inputTokenCeiling * PRICING.embedding.input / 1e6
    : (inputTokenCeiling * PRICING.generation.cacheWrite * (longContext ? 2 : 1)
      + outputTokenCeiling * PRICING.generation.output * (longContext ? 1.5 : 1)) / 1e6;
  return { usd, model, endpoint, inputTokenCeiling, outputTokenCeiling,
    task: String((body.text as { format?: { name?: string } } | undefined)?.format?.name ?? 'embeddings'),
    payloadHash: createHash('sha256').update(serialized).digest('hex') };
}

function durableAppend(file: string, entry: Entry) {
  const fd = openSync(file, 'a', 0o600);
  try { appendFileSync(fd, JSON.stringify(entry) + '\n'); fsyncSync(fd); }
  finally { closeSync(fd); }
}

export class DurableBudget {
  private outstanding = new Map<string, Reservation>();
  private settled = new Set<string>();
  private paidUpperUsd = 0;
  private token = randomUUID();
  private closed = false;
  blocked = false;
  requests = 0;

  constructor(readonly ledger: string, readonly lock: string, readonly capUsd = 10) {
    if (!Number.isFinite(capUsd) || capUsd <= 0 || capUsd > 10) throw new Error('Owner-approved evaluation cap is at most US$10.');
    try {
      const fd = openSync(lock, 'wx', 0o600);
      try { writeFileSync(fd, JSON.stringify({ pid: process.pid, host: hostname(), token: this.token, utc: new Date().toISOString() })); fsyncSync(fd); }
      finally { closeSync(fd); }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw new Error('An evaluation lock exists. Verify its PID is stopped before explicitly recovering the lock; no automatic concurrent restart.');
      }
      throw error;
    }
    try {
      if (existsSync(ledger)) {
        const text = readFileSync(ledger, 'utf8');
        const lines = text.split('\n');
        // An incomplete final append cannot have preceded fetch (reserve is fsynced
        // before sending), or represents a lost settlement (retain its reservation).
        if (lines.at(-1)) {
          const tail = lines.pop()!;
          writeFileSync(ledger + `.partial-${Date.now()}`, tail, { mode: 0o600 });
          truncateSync(ledger, Buffer.byteLength(text.slice(0, text.lastIndexOf('\n') + 1), 'utf8'));
          const fd = openSync(ledger, 'r+'); try { fsyncSync(fd); } finally { closeSync(fd); }
        }
        for (const line of lines.filter(Boolean)) this.apply(JSON.parse(line) as Entry);
      }
      if (this.accountedUpperUsd > capUsd + 1e-9) throw new Error('Existing ledger already exceeds this cap.');
    } catch (error) { this.close(); throw error; }
  }

  private apply(entry: Entry) {
    if (!entry.id || !Number.isFinite(entry.usd) || entry.usd < 0) throw new Error('Malformed paid-evaluation ledger.');
    if (entry.kind === 'reserve') {
      if (this.outstanding.has(entry.id) || this.settled.has(entry.id)) throw new Error('Duplicate reservation in paid-evaluation ledger.');
      this.outstanding.set(entry.id, entry); this.requests++;
    } else if (entry.kind === 'settle') {
      if (!this.outstanding.has(entry.id) || this.settled.has(entry.id)) throw new Error('Settlement without an open reservation.');
      this.outstanding.delete(entry.id); this.settled.add(entry.id); this.paidUpperUsd += entry.usd;
    } else throw new Error('Unknown paid-evaluation ledger entry.');
  }

  get accountedUpperUsd() { return this.paidUpperUsd + [...this.outstanding.values()].reduce((sum, item) => sum + item.usd, 0); }
  get pendingRequests() { return this.outstanding.size; }

  reserve(endpoint: string, body: Record<string, unknown>) {
    if (this.closed || this.blocked) throw new BudgetExceeded('Paid evaluation is closed or budget-blocked.');
    const item = reservationFor(endpoint, body);
    if (this.accountedUpperUsd + item.usd > this.capUsd) {
      this.blocked = true;
      throw new BudgetExceeded(`US$${this.capUsd} guard: next worst-case request cannot be reserved.`);
    }
    const entry: Reservation = { ...item, kind: 'reserve', id: randomUUID(), utc: new Date().toISOString() };
    durableAppend(this.ledger, entry); this.apply(entry);
    return entry;
  }

  settle(reservation: Reservation, status: number | 'network-error', data?: unknown) {
    if (!this.outstanding.has(reservation.id)) throw new Error('Reservation already settled or does not belong to this journal.');
    const body = data as { usage?: { input_tokens?: number; prompt_tokens?: number; output_tokens?: number };
      id?: string; model?: string } | undefined;
    const input = body?.usage?.input_tokens ?? body?.usage?.prompt_tokens;
    const output = reservation.endpoint === '/v1/embeddings' ? 0 : body?.usage?.output_tokens;
    const usageKnown = Number.isInteger(input) && Number(input) >= 0 && Number.isInteger(output) && Number(output) >= 0;
    const overrun = usageKnown && (Number(input) > reservation.inputTokenCeiling || Number(output) > reservation.outputTokenCeiling);
    const longContext = reservation.inputTokenCeiling > 272_000;
    const amount = !usageKnown ? reservation.usd : reservation.endpoint === '/v1/embeddings'
      ? Number(input) * PRICING.embedding.input / 1e6
      : (Number(input) * PRICING.generation.cacheWrite * (longContext ? 2 : 1)
        + Number(output) * PRICING.generation.output * (longContext ? 1.5 : 1)) / 1e6;
    const entry: Settlement = { kind: 'settle', id: reservation.id, usd: amount, status, usageKnown,
      utc: new Date().toISOString(), inputTokens: usageKnown ? Number(input) : undefined,
      outputTokens: usageKnown ? Number(output) : undefined, responseId: body?.id, responseModel: body?.model };
    durableAppend(this.ledger, entry); this.apply(entry);
    if (overrun || this.accountedUpperUsd > this.capUsd + 1e-9) {
      this.blocked = true; throw new Error('Provider usage exceeded the conservative reservation. Stop paid evaluation and review ledger.');
    }
    return entry;
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (existsSync(this.lock) && JSON.parse(readFileSync(this.lock, 'utf8')).token === this.token) unlinkSync(this.lock);
  }
}

export function budgetedFetch(realFetch: typeof fetch, budget: DurableBudget): typeof fetch {
  return async (input, init) => {
    const url = new URL(String(input));
    if (url.origin !== 'https://api.openai.com' || !['/v1/responses', '/v1/embeddings'].includes(url.pathname) || init?.method !== 'POST') {
      throw new Error('Unexpected paid-evaluation endpoint.');
    }
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    if (url.pathname === '/v1/responses' && body.service_tier === undefined) {
      body.service_tier = 'default';
      init = { ...init, body: JSON.stringify(body) };
    }
    const reservation = budget.reserve(url.pathname, body);
    let response: Response;
    try { response = await realFetch(input, init); }
    catch (error) { budget.settle(reservation, 'network-error'); throw error; }
    const data: unknown = await response.clone().json().catch(() => undefined);
    budget.settle(reservation, response.status, data);
    return response;
  };
}
