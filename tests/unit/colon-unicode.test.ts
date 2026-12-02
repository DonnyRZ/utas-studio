import { expect, it } from 'vitest';
import { colonFailure, colonOccurrences, colonProofFailure } from '../../src/server/ai/colon-check';

const startBoundary = '🙂' + 'x'.repeat(57) + '\nA: Halo.';
const endBoundary = 'A: ' + 'x'.repeat(78) + '🙂' + 'tail';
const bothBoundaries = '🙂' + 'x'.repeat(57) + '\nA: ' + 'y'.repeat(78) + '🙂' + 'tail';
const decision = (contextQuote: string) => ({ ordinal: 1, contextQuote, kind: 'dialogue' as const, reason: 'Penutur menyampaikan ucapan.' });

it('memperluas batas awal satu unit agar konteks tidak dimulai di low surrogate', () => {
  expect(startBoundary.indexOf(':') - 60).toBe(1);
  const context = colonOccurrences(startBoundary)[0].contextQuote;
  expect(context).toBe(startBoundary);
  expect(context.startsWith('🙂')).toBe(true);
  expect(context.isWellFormed()).toBe(true);
  expect(colonProofFailure(startBoundary, [decision(context)])).toBe('');
});

it('memperluas batas akhir satu unit agar konteks tidak berakhir di high surrogate', () => {
  const rawEnd = endBoundary.indexOf(':') + 81;
  expect(endBoundary.slice(0, rawEnd).isWellFormed()).toBe(false);
  const context = colonOccurrences(endBoundary)[0].contextQuote;
  expect(context).toBe(endBoundary.slice(0, rawEnd + 1));
  expect(context.endsWith('🙂')).toBe(true);
  expect(context.isWellFormed()).toBe(true);
  expect(colonProofFailure(endBoundary, [decision(context)])).toBe('');
});

it('mempertahankan kedua emoji persis ketika kedua batas membelah pasangan surrogate', () => {
  const rawEnd = bothBoundaries.indexOf(':') + 81;
  const context = colonOccurrences(bothBoundaries)[0].contextQuote;
  expect(context).toBe(bothBoundaries.slice(0, rawEnd + 1));
  expect([...context].filter(value => value === '🙂')).toHaveLength(2);
  expect(context).not.toContain('\uFFFD');
  expect(context.isWellFormed()).toBe(true);
});

it.each([
  { text: startBoundary, quote: startBoundary.slice(1) },
  { text: endBoundary, quote: endBoundary.slice(0, endBoundary.indexOf(':') + 81) },
])('menolak kutipan model setengah surrogate walaupun merupakan substring JS persis', ({ text, quote }) => {
  expect(text.includes(quote)).toBe(true);
  expect(quote.isWellFormed()).toBe(false);
  const colons = [decision(quote)];
  expect(colonProofFailure(text, colons)).toMatch(/Unicode/);
  expect(colonFailure(text, { slot: 1, valid: true, proofValid: true, reason: '', colons, returnedSlots: [1] })).toMatch(/Unicode/);
});

it('jendela tanpa pasangan terbelah dan label emoji tetap identik', () => {
  for (const text of ['a'.repeat(65) + ': ' + 'b'.repeat(90), '👩🏽‍💻: Sudah selesai.\n🧑🏻‍💼: Terima kasih.']) {
    const actual = colonOccurrences(text);
    expect(actual).toEqual([...text.matchAll(/:/gu)].map((match, index) => ({ ordinal: index + 1,
      contextQuote: text.slice(Math.max(0, match.index! - 60), Math.min(text.length, match.index! + 81)) })));
    expect(colonProofFailure(text, actual.map(item => ({ ...item, kind: 'dialogue' as const, reason: 'Penutur berbicara.' })))).toBe('');
  }
});
