import { expect, it } from 'vitest';
import { writeSchema } from '../../src/server/ai/schemas';

it('kontrak penulis menolak tanda baca yang selalu dilarang tetapi menerima titik dua dialog', () => {
  for (const text of ['Satu; dua', 'Satu—dua']) expect(writeSchema.safeParse({items:[{slot:1,text}]}).success).toBe(false);
  expect(writeSchema.safeParse({items:[{slot:1,text:'A: "Sudah?"\nB: "Belum."'}]}).success).toBe(true);
});
