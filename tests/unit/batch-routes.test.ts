import { expect, it } from 'vitest';
import type { Batch } from '../../src/domain/types';
import { batchMutationPath, retainBatchScope } from '../../src/domain/batch-routes';

const free: Batch = { id: 19, topic: 'Topik', targetCount: 3, versionId: 0,
  profiles: ['Kreatif bebas'], createdAt: '', drafts: [] };
const styled: Batch = { ...free, versionId: 31, profiles: ['Gaya pilihan'], styleLibraryId: 7 };

it('mempertahankan endpoint lama untuk batch bebas', () => {
  expect(batchMutationPath(free)).toBe('batches/19');
  expect(batchMutationPath({ ...free, styleLibraryId: null })).toBe('batches/19');
});
it('menggunakan namespace gaya dari metadata publik atau snapshot lama', () => {
  expect(batchMutationPath(styled)).toBe('styles/7/batches/19');
  expect(batchMutationPath({ ...styled, styleLibraryId: undefined,
    styleContext: { libraryId: 7, name: 'Gaya pilihan', version: { id: 31, blueprint: { profiles: [], sourceCount: 0, checks: [] } } } }))
    .toBe('styles/7/batches/19');
});
it('poll server lama tidak menghilangkan scope yang sudah diketahui', () => {
  const legacyResponse = { ...styled, styleLibraryId: undefined, drafts: [] };
  const retained = retainBatchScope(legacyResponse, styled);
  expect(retained.styleLibraryId).toBe(7);
  expect(batchMutationPath(retained)).toBe('styles/7/batches/19');
  expect(retainBatchScope({ ...free, id: 20 }, styled).styleLibraryId).toBeUndefined();
});
it('metadata baru yang eksplisit tetap menjadi sumber kebenaran', () => {
  expect(retainBatchScope({ ...free, styleLibraryId: null }, styled).styleLibraryId).toBeNull();
  expect(retainBatchScope({ ...styled, styleLibraryId: 8 }, styled).styleLibraryId).toBe(8);
});
it('batch bergaya tanpa scope tidak dikirim sebagai batch bebas', () => {
  expect(() => batchMutationPath({ ...styled, styleLibraryId: undefined })).toThrow(/Informasi gaya/);
  expect(() => batchMutationPath({ ...styled, profiles: ['Kreatif bebas'], styleLibraryId: undefined })).toThrow(/Informasi gaya/);
  expect(() => batchMutationPath({ ...styled, styleLibraryId: 0 })).toThrow(/Informasi gaya/);
});
