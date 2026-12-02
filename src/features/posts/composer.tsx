'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Button, Headline, Notice } from '../../components/ui';
import { Icon, Spark } from '../../components/icons';
import { length } from '../../domain/text';
import { TARGET, type Batch, type Job } from '../../domain/types';
import { FREE_WRITING } from '../../domain/free-writing';
import { DEMO_EXPLANATION, DEMO_TOPIC } from '../../domain/demo';
import { api } from '../studio/api';
import { useStudio } from '../studio/provider';
import styles from './posts.module.css';

export function Composer({ initial, openHistory }: { initial: string; openHistory: () => void }) {
  const { job, start, setBatch, studio } = useStudio();
  const demo = studio?.mode === 'demo';
  const [topic, setTopic] = useState(initial || (demo ? DEMO_TOPIC : ''));
  const [count, setCount] = useState(TARGET);
  const [styleKey, setStyleKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const demoMismatch = demo && topic.trim() !== DEMO_TOPIC;
  const libraries = studio?.libraries ?? [];
  const selectedStyle = libraries.find(library => String(library.id) === styleKey);
  const available = (library: typeof libraries[number]) => !!library.versionId && library.ready !== false;
  const styleUnavailable = !!styleKey && (!selectedStyle || !available(selectedStyle));
  const styleIssue = styleUnavailable ? selectedStyle
    ? 'Blueprint gaya ini belum siap. Perbarui melalui Kelola gaya, atau pilih gaya lain.'
    : 'Gaya dari tautan ini tidak tersedia. Pilih gaya lain atau Kreatif bebas.' : '';
  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get('style');
    if (requested !== null) setStyleKey(requested);
  }, []);
  return <section className={styles.create} aria-labelledby="post-heading">
    <div className={`row between ${styles.heading}`}>
      <div className="row"><Headline id="post-heading">Mau bahas apa hari ini?</Headline><Spark className={styles.spark} /></div>
      <Button tone="ghost" className={styles.desktopHistory} icon="history" onClick={openHistory}>Riwayat</Button>
    </div>
    <form className={styles.composer} onSubmit={async (event) => {
      event.preventDefault();
      if (busy || job || styleUnavailable) return;
      if (demoMismatch) {
        setError(DEMO_EXPLANATION);
        return;
      }
      setBusy(true);
      setError('');
      try {
        const queued = await api<Job>(selectedStyle ? `styles/${selectedStyle.id}/batches` : 'batches', 'POST', { topic, count,
          ...(selectedStyle ? { libraryId: selectedStyle.id } : {}) });
        const next: Batch = { id: queued.batchId!, topic: topic.trim(), targetCount: count, versionId: selectedStyle?.versionId ?? 0,
          profiles: [selectedStyle?.name ?? FREE_WRITING], styleLibraryId: selectedStyle?.id ?? null,
          drafts: [], createdAt: new Date().toISOString() };
        setBatch(next);
        start(queued);
      } catch (err) { setError((err as Error).message); }
      finally { setBusy(false); }
    }}>
      <div className={styles.fields}>
        <label htmlFor="topic" className={styles.topicLabel}>Topik postingan</label>
        <textarea id="topic" placeholder="Misalnya, susahnya cari kerja pertama…" value={topic} inputMode="text"
          onChange={(event) => { setTopic(event.target.value); setError(''); }} />
        <div className={styles.composeMeta}>
          <label className={styles.styleChoice} htmlFor="writing-style">
            <span className="sr">Gaya penulisan</span><Icon name="edit" />
            <select id="writing-style" value={styleKey} disabled={busy || !!job} onChange={event => {
              setStyleKey(event.target.value); setError('');
            }}>
              <option value="">{FREE_WRITING}</option>
              {styleKey && !selectedStyle && <option value={styleKey} disabled>Gaya tidak tersedia</option>}
              {libraries.map(library => <option key={library.id} value={library.id} disabled={!available(library)}>
                {library.name}{available(library) ? '' : ' · Blueprint belum siap'}
              </option>)}
            </select>
          </label>
          <label className={styles.quantity} htmlFor="draft-count">Jumlah utas
            <select id="draft-count" value={count} disabled={busy || !!job}
              onChange={(event) => setCount(Number(event.target.value))}>
              {Array.from({ length: TARGET }, (_, index) => index + 1).map(value =>
                <option key={value} value={value}>{value}</option>)}
            </select>
          </label>
        </div>
        <Link className={styles.manageStyles} href="/gaya">Kelola gaya</Link>
        <div className={styles.composeActions}>
          {demoMismatch && <Button className={styles.demoReset} tone="blue" onClick={() => {
            setTopic(DEMO_TOPIC);
            setError('');
          }}>Pakai topik demo</Button>}
          <Button tone="primary" className={styles.generate} icon="arrow" type="submit" busy={busy}
            disabled={!topic.trim() || !!job || styleUnavailable || length(topic.trim()) > 1000}>{demo ? `Lihat ${count} contoh` : `Buat ${count} postingan`}</Button>
        </div>
        {demo && !error && <p className="notice info">{DEMO_EXPLANATION}</p>}
        <Notice>{length(topic.trim()) > 1000 ? 'Topik maksimal 1.000 karakter.' : styleIssue || error}</Notice>
      </div>
      <picture className={styles.pencil}>
        <source media="(max-width: 700px)" srcSet="/assets/mobile-pencil.webp" />
        <img src="/assets/pencil.webp" alt="" />
      </picture>
    </form>
  </section>;
}
