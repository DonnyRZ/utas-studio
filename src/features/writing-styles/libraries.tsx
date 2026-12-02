'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Dialog, DialogActions } from '../../components/dialog';
import { Button, Headline, Notice } from '../../components/ui';
import type { LibraryDetail } from '../../domain/types';
import { api } from '../studio/api';
import { useStudio } from '../studio/provider';
import { Examples } from './examples';
import { BlueprintPanel } from './blueprint-panel';
import styles from './styles.module.css';

export function StyleLibraries() {
  const { studio, job, refresh, setBatch } = useStudio();
  const [selected, setSelected] = useState<number | null>(null);
  const [detail, setDetail] = useState<LibraryDetail | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [loadAttempt, setLoadAttempt] = useState(0);
  const reload = useCallback(async () => {
    await refresh();
    if (selected) setDetail(await api<LibraryDetail>(`styles/${selected}`));
  }, [refresh, selected]);
  useEffect(() => {
    if (!selected) return;
    let alive = true;
    api<LibraryDetail>(`styles/${selected}`).then(value => { if (alive) setDetail(value); })
      .catch(err => { if (alive) setError((err as Error).message); });
    return () => { alive = false; };
  }, [selected, job?.id, job?.status, studio, loadAttempt]);
  if (!studio) return null;
  const savedSources = detail?.active?.blueprint.sources ?? [];
  const referencesChanged = !!savedSources.length && !!detail && (savedSources.length !== detail.examples.length ||
    savedSources.some(source => !detail.examples.some(example => example.id === source.id &&
      example.revision === source.revision && example.text === source.text)));
  return <section className="stack" aria-labelledby="style-heading">
    <div className="row between"><Headline blue id="style-heading">{detail && selected ? detail.library.name : 'Gaya Penulisan'}</Headline>
      {selected ? <Button tone="ghost" onClick={() => { setSelected(null); setDetail(null); setError(''); }}>Semua gaya</Button>
        : <Button icon="plus" tone="primary" onClick={() => { setCreating(true); setError(''); }}>Buat gaya</Button>}
    </div>
    <Notice>{!creating && error}</Notice>
    {selected && !detail ? error ? <div>
      <Button icon="refresh" onClick={() => { setError(''); setLoadAttempt(attempt => attempt + 1); }}>Coba buka lagi</Button>
    </div> : <p role="status">Membuka gaya…</p> : detail && selected ? <>
      <ol className={styles.steps} aria-label="Langkah gaya">
        <li data-done={detail.examples.length > 0}>Tambahkan referensi</li>
        <li data-done={!!detail.active}>Tinjau blueprint</li>
        <li>Pilih saat membuat utas</li>
      </ol>
      {!!savedSources.length && <div className="row"><span className="chip">Siap dipakai · {savedSources.length} referensi tersimpan</span>
        <Link href={`/?style=${selected}`} onNavigate={() => setBatch(null)}>Buat postingan dengan gaya ini</Link></div>}
      {referencesChanged && <Notice info>Referensi berubah. Versi aktif masih memakai {savedSources.length} referensi tersimpan,
        sedangkan pustaka saat ini berisi {detail.examples.length} referensi. Pilih Perbarui Blueprint, tinjau, lalu simpan versi baru
        agar perubahan dipakai untuk postingan berikutnya.</Notice>}
      <div className={styles.columns} data-blueprint-first={!!detail.active || job?.kind === 'analyze' && job.libraryId === selected || !!detail.analysis}>
        <div className={styles.libraryColumn}><Examples examples={detail.examples} basePath={`styles/${selected}/examples`} onChanged={reload} single /></div>
        <div className={styles.blueprintColumn}><BlueprintPanel data={{ ...studio, ...detail }} libraryId={selected} onChanged={reload} /></div>
      </div>
    </> : studio.libraries?.length ? <div className={styles.libraryGrid}>
      {studio.libraries.map(library => <button key={library.id} className={styles.libraryCard} onClick={() => {
        setDetail(null); setSelected(library.id); setError('');
      }}><img src="/assets/notebook.webp" alt="" /><span><strong>{library.name}</strong>
        <small>{library.exampleCount} referensi di pustaka · {library.ready ? 'Versi tersimpan siap dipakai' : library.versionId ? 'Perbarui blueprint' : 'Belum ada blueprint'}</small></span>
        <span aria-hidden>→</span></button>)}
    </div> : <div className={`panel stack ${styles.empty}`}>
      <img className={styles.art} src="/assets/paper.webp" alt="" />
      <h2>Kumpulkan gaya yang kamu suka</h2>
      <p>Beri nama gaya, tambahkan utas referensi, lalu tinjau blueprint-nya. Kamu bisa memilih gaya itu untuk topikmu sendiri.</p>
      <Button tone="primary" icon="plus" onClick={() => setCreating(true)}>Buat gaya pertama</Button>
    </div>}
    {creating && <Dialog title="Buat gaya penulisan" close={() => { if (!busy) setCreating(false); }}>
      <form className="stack" onSubmit={async event => {
        event.preventDefault(); if (busy) return;
        setBusy(true); setError('');
        try {
          const created = await api<LibraryDetail>('styles', 'POST', { name });
          setSelected(created.library.id); setDetail(created); setCreating(false); setName(''); await refresh();
        } catch (err) { setError((err as Error).message); }
        finally { setBusy(false); }
      }}><label className="label">Nama gaya<input type="text" maxLength={80} required value={name}
        onChange={event => setName(event.target.value)} placeholder="Misalnya, Gaya viral satu" /></label>
        <p className="muted">Setiap gaya punya referensi dan blueprint sendiri.</p>
        <Notice>{error}</Notice>
        <DialogActions><Button onClick={() => setCreating(false)} disabled={busy}>Batal</Button>
          <Button type="submit" tone="primary" busy={busy} disabled={!name.trim()}>Buat gaya</Button></DialogActions>
      </form>
    </Dialog>}
  </section>;
}
