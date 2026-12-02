import { TARGET, type Slot, type StyleContext } from '../../domain/types';
import { FREE_WRITING } from '../../domain/free-writing';
import { mode } from '../config';
import { pool } from '../db/client';
import { Problem } from '../errors';
import { ask } from './openai';
import { plan } from './prompts/drafts';
import { planSchema } from './schemas';
import { styleWriterContext, styleWritingInstruction } from './style-transfer';

export type Pending = Slot & { feedback?: string; replan?: boolean; avoid?: string };

export async function makePlan(id: number, userPrompt: string, count = TARGET, style?: StyleContext): Promise<Slot[]> {
  const slots = Array.from({ length: count }, (_, index) => ({ slot: index + 1 }));
  if (mode === 'demo') return slots.map(item => ({ ...item, profile: FREE_WRITING, angle: 'Contoh ' + item.slot, device: '' }));
  const { rows } = await pool.query<{ angle: string }>(
    'SELECT angle FROM drafts INNER JOIN batches ON batches.id=drafts.batch_id WHERE batches.topic=$1 AND batches.id<>$2 AND batches.mode=$3 ORDER BY batches.id DESC LIMIT 50',
    [userPrompt, id, mode]);
  const { items } = await ask('plan_drafts', plan + (style ? '\n' + styleWritingInstruction : ''), {
    userPrompt, slots, historic: rows.map(({ angle }) => angle),
    ...(style ? { referenceStyle: styleWriterContext(style) } : {}),
  }, planSchema, style ? 'medium' : 'low');
  return slots.map(slot => {
    const matches = items.filter(item => item.slot === slot.slot);
    if (matches.length !== 1 || !matches[0].angle.trim()) throw new Problem(502, 'Rencana ide belum lengkap.');
    return { ...slot, profile: FREE_WRITING, angle: matches[0].angle, device: '' };
  });
}

export async function reviseIdeas(userPrompt: string, pending: Pending[], angles: string[], style?: StyleContext) {
  const { items } = await ask('revise_ideas', plan + (style ? '\n' + styleWritingInstruction : ''), {
    userPrompt, slots: pending.map(({ slot, angle, feedback, avoid }) => ({ slot, angle, feedback, avoid })), historic: angles,
    ...(style ? { referenceStyle: styleWriterContext(style) } : {}),
  }, planSchema, style ? 'medium' : 'low');
  return pending.map(slot => {
    const matches = items.filter(item => item.slot === slot.slot);
    return matches.length === 1 && matches[0].angle.trim() ? { ...slot, angle: matches[0].angle, replan: false } : slot;
  });
}
