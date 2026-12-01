import type { Version } from './types';

export const FREE_WRITING = 'Kreatif bebas';
// Stored batch compatibility only; no reference profile or creative rubric is applied.
export const freeWritingVersion: Version = {
  id: 0, blueprint: { profiles: [], sourceCount: 0, checks: [] },
};
