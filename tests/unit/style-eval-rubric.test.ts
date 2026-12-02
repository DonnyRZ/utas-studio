import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
import { expect, it } from 'vitest';
import { AUDIT_POLICY } from '../../scripts/eval-style/consensus';

async function readRubric() {
  const text = await readFile(new URL('../../scripts/eval-reference-style.ts', import.meta.url), 'utf8');
  const source = ts.createSourceFile('eval-reference-style.ts', text, ts.ScriptTarget.Latest, true);
  const declarations = source.statements.filter(ts.isVariableStatement)
    .flatMap(statement => statement.declarationList.declarations)
    .filter(declaration => ts.isIdentifier(declaration.name) && declaration.name.text === 'finalRubric');
  expect(declarations).toHaveLength(1);
  const initializer = declarations[0].initializer;
  if (!initializer || !ts.isNoSubstitutionTemplateLiteral(initializer)) {
    throw new Error('The independent rubric must remain a single pinned literal.');
  }
  return initializer.text;
}

it('pins the actual independent rubric literal without executing the paid evaluation harness', async () => {
  expect(createHash('sha256').update(await readRubric()).digest('hex')).toBe(AUDIT_POLICY.rubricSha256);
});

it('keeps non-punctuation criteria byte-identical when adding the owner clock exception', async () => {
  const lines = (await readRubric()).split('\n');
  const punctuationStart = lines.findIndex(line => line.startsWith('Nilai punctuationValid'));
  const styleStart = lines.findIndex(line => line.startsWith('Referensi beragam:'));
  expect(punctuationStart).toBe(3);
  expect(styleStart).toBeGreaterThan(punctuationStart);
  const unchanged = [...lines.slice(0, punctuationStart), ...lines.slice(styleStart)].join('\n');
  expect(createHash('sha256').update(unchanged).digest('hex'))
    .toBe('8734f46a17079cc88f33f37aaffd4c6abac8857a4be70a2f73f0f52d39cc3c53');
});

it('independently permits clock notation and flexible dialogue while keeping every other colon use prohibited', async () => {
  const rubric = await readRubric();
  expect(rubric).toContain('Titik dua boleh dalam notasi jam/waktu');
  expect(rubric).toContain('termasuk ucapan atau petunjuk aksi penutur setelah titik dua');
  expect(rubric).toContain('notasi jam/waktu tidak perlu dianggap dialog agar diizinkan');
  expect(rubric).toContain('Petikan, tanda aksi tertentu, tata baris, dan jumlah giliran tidak diwajibkan');
  expect(rubric).toContain('Setiap titik dua aktual harus berfungsi sebagai dialog atau notasi jam/waktu');
  expect(rubric).toContain('judul, pengantar, daftar, atribut, rasio, atau URL tetap tidak boleh');
  expect(rubric).toContain('Titik koma dan em dash tidak boleh ada');
  expect(rubric).not.toMatch(/\d+:\d+/);
});
