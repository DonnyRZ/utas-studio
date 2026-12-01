'use client';

import { useState } from 'react';
import { Button, Headline, Notice } from '../../components/ui';
import { Spark } from '../../components/icons';
import { length } from '../../domain/text';
import type { Batch, Job } from '../../domain/types';
import { FREE_WRITING } from '../../domain/free-writing';
import { DEMO_EXPLANATION, DEMO_TOPIC } from '../../domain/demo';
import { api } from '../studio/api';
import { useStudio } from '../studio/provider';
import styles from './posts.module.css';

export function Composer({ initial, openHistory }: { initial: string; openHistory: () => void }) {
  const { job, start, setBatch, studio } = useStudio();
  const demo = studio?.mode === 'demo';
  const [topic, setTopic] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const effectiveTopic = demo ? DEMO_TOPIC : topic;
  return <section aria-labelledby="post-heading">
    <div className={`row between ${styles.heading}`}>
      <div className="row"><Headline id="post-heading">Mau bahas apa hari ini?</Headline><Spark className={styles.spark} /></div>
      <Button tone="ghost" icon="history" onClick={openHistory}>Riwayat</Button>
    </div>
    <form className={styles.composer} onSubmit={async (event) => {
      event.preventDefault();
      if (busy || job) return;
      setBusy(true);
      setError('');
      try {
        const queued = await api<Job>('batches', 'POST', { topic: effectiveTopic });
        const next: Batch = { id: queued.batchId!, topic: effectiveTopic.trim(), versionId: 0,
          profiles: [FREE_WRITING], drafts: [], createdAt: new Date().toISOString() };
        setBatch(next);
        start(queued);
      } catch (err) { setError((err as Error).message); }
      finally { setBusy(false); }
    }}>
      <div className={styles.fields}>
        <label htmlFor="topic" className="sr">Topik postingan</label>
        <textarea id="topic" placeholder="Misalnya, suka dukanya jualan online…" value={effectiveTopic} readOnly={demo}
          onChange={(event) => setTopic(event.target.value)} />
        <div className="row between">
          <span className="chip">{FREE_WRITING}</span>
          <Button tone="primary" icon="arrow" type="submit" busy={busy}
            disabled={!effectiveTopic.trim() || !!job || length(effectiveTopic.trim()) > 1000}>{demo ? 'Lihat 25 contoh' : 'Buat 25 postingan'}</Button>
        </div>
        {demo && <p>{DEMO_EXPLANATION}</p>}
        <Notice>{length(effectiveTopic.trim()) > 1000 ? 'Topik maksimal 1.000 karakter.' : error}</Notice>
      </div>
      <img src="/assets/pencil.webp" className={styles.pencil} alt="" />
    </form>
  </section>;
}
