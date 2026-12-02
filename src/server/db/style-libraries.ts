import type { StyleContext, StyleLibrary } from '../../domain/types';
import { mode } from '../config';
import { Problem } from '../errors';
import { pool } from './client';
import { activeVersion } from './versions';

export async function listLibraries(): Promise<StyleLibrary[]> {
  const { rows } = await pool.query<StyleLibrary>(`SELECT l.id,l.name,
    (SELECT count(*)::integer FROM examples e WHERE e.library_id=l.id AND NOT e.archived) AS "exampleCount",
    b.id AS "versionId",
    CASE WHEN jsonb_typeof(b.data->'sources')='array' THEN jsonb_array_length(b.data->'sources')>0 ELSE false END AS ready
    FROM style_libraries l LEFT JOIN LATERAL
      (SELECT id,data FROM blueprints WHERE library_id=l.id AND mode=$1 ORDER BY id DESC LIMIT 1) b ON true
    ORDER BY l.id DESC`, [mode]);
  return rows;
}

export async function getLibrary(id: number) {
  const library = (await listLibraries()).find(item => item.id === id);
  if (!library) throw new Problem(404, 'Gaya tidak ditemukan.');
  return library;
}

export async function createLibrary(name: string) {
  try {
    const { rows: [row] } = await pool.query<{ id: number }>('INSERT INTO style_libraries(name) VALUES ($1) RETURNING id', [name.trim()]);
    return getLibrary(row.id);
  } catch (error) {
    if ((error as { code?: string }).code === '23505') throw new Problem(409, 'Nama gaya sudah digunakan.');
    throw error;
  }
}

export async function snapshotStyle(libraryId: number): Promise<StyleContext> {
  const library = await getLibrary(libraryId);
  const version = await activeVersion(libraryId);
  if (!version || !version.blueprint.sources?.length) {
    throw new Problem(409, 'Buat atau perbarui blueprint gaya ini sebelum digunakan.');
  }
  return { libraryId, name: library.name, version };
}
