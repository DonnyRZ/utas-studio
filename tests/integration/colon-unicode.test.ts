import { Client } from 'pg';
import { expect, it } from 'vitest';
import { colonOccurrences, colonProofFailure } from '../../src/server/ai/colon-check';

const url = process.env.UTAS_TEST_DATABASE_URL;
(url ? it : it.skip)('konteks batas surrogate lolos validasi dan cast JSONB read-only tanpa mengganti Unicode', async () => {
  if (!new URL(url!).pathname.endsWith('_test')) throw new Error('Use a disposable test database.');
  const client = new Client({ connectionString: url, options: '-c default_transaction_read_only=on' });
  try {
    await client.connect();
    expect((await client.query('SHOW transaction_read_only')).rows[0].transaction_read_only).toBe('on');
    const samples = ['🙂' + 'x'.repeat(57) + '\nA: Halo.', 'A: ' + 'x'.repeat(78) + '🙂' + 'tail',
      '🙂' + 'x'.repeat(57) + '\nA: ' + 'y'.repeat(78) + '🙂' + 'tail'];
    for (const text of samples) {
      const colons = colonOccurrences(text).map(item => ({ ...item, kind: 'dialogue' as const, reason: 'Penutur berbicara.' }));
      expect(colons.every(item => item.contextQuote.isWellFormed())).toBe(true);
      expect(colonProofFailure(text, colons)).toBe('');
      const payload = { colons };
      const { rows: [row] } = await client.query('SELECT $1::jsonb AS value', [JSON.stringify(payload)]);
      expect(row.value).toEqual(payload);
    }
    const broken = samples[0].slice(1);
    expect(samples[0].includes(broken)).toBe(true);
    expect(colonProofFailure(samples[0], [{ ordinal: 1, contextQuote: broken, kind: 'dialogue' as const, reason: 'Kutipan terpotong.' }])).toMatch(/Unicode/);
    await expect(client.query('SELECT $1::jsonb', [JSON.stringify({ contextQuote: broken })])).rejects.toMatchObject({ code: '22P02' });
  } finally { await client.end(); }
});
