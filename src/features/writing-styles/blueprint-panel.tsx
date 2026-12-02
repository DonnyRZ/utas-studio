'use client';

import { useState } from 'react';
import { Button, JobStatus, Notice } from '../../components/ui';
import type { Job, Studio } from '../../domain/types';
import { api } from '../studio/api';
import { useStudio } from '../studio/provider';
import { Profiles } from './profiles';
import { Preview } from './preview';
import styles from './styles.module.css';

export function BlueprintPanel({ data, libraryId, onChanged }: {
  data: Studio; libraryId: number; onChanged?: () => Promise<unknown>;
}) {
  const { start, job } = useStudio();
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { examples, active, analysis } = data;
  const ready = !job && analysis?.status === 'done' && analysis.result ? analysis : null;
  const failure = error || (!job && analysis?.status === 'failed' ? analysis.error : null);
  const analyzing = job?.kind === 'analyze' && job.libraryId === libraryId ? job : null;

  const analyze = async () => {
    setBusy(true);
    setError('');
    try { start(await api<Job>(`styles/${libraryId}/analyze`, 'POST', {})); }
    catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  };

  return <section className="stack" aria-label="Blueprint">
    {analyzing && <div className={`panel stack ${styles.analysis}`}>
      <img className={styles.analysisArt} src="/assets/paper.webp" alt="" />
      <h2>Menganalisis contoh</h2>
      <JobStatus job={analyzing} />
    </div>}
    {failure && <div className={`panel stack ${styles.analysis}`}>
      <img className={styles.analysisArt} src="/assets/paper.webp" alt="" />
      <h2>Analisis belum berhasil</h2>
      <p>{examples.length} contoh tetap tersimpan.</p>
      <Notice>{failure}</Notice>
      <Button icon="refresh" tone="primary" busy={busy} disabled={examples.length < 2 || !!job}
        onClick={() => void analyze()}>Coba lagi</Button>
    </div>}
    {(active || !analyzing && !failure) && <div className={`panel stack ${active ? '' : styles.empty}`}>
      {active ? <>
        <div className={styles.activeHead}>
          <div className="stack"><h2>Blueprint</h2><div><span className="chip">Versi {active.id} · Aktif</span></div></div>
          <img src="/assets/style-girl.webp" className={styles.styleArt} alt="" />
        </div>
        <Profiles profiles={active.blueprint.profiles} />
      </> : <div className={styles.blankBlueprint}>
        <img src="/assets/notebook.webp" className={styles.art} alt="" />
        <h2>Blueprint belum dibuat</h2>
      </div>}
      {examples.length === 1 && <p className="muted">Tambahkan satu contoh lagi untuk mulai.</p>}
      {!analyzing && !failure && (ready || examples.length > 0) && <div className={styles.blueprintActions}>
        {ready && <Button tone="blue" icon="arrow" onClick={() => setPreview(true)}>Buka pratinjau</Button>}
        {!!examples.length && <Button icon="refresh" tone={ready ? 'secondary' : 'primary'}
          disabled={examples.length < 2 || !!job} busy={busy} onClick={() => void analyze()}>
          {active ? 'Perbarui Blueprint' : 'Buat Blueprint'}</Button>}
      </div>}
      {active && <p className="muted">Pilih gaya ini saat membuat postingan. Referensi membantu penyampaian, topikmu tetap menentukan isi.</p>}
    </div>}
    {preview && ready?.result && <Preview id={ready.id} blueprint={ready.result} active={active} close={() => setPreview(false)}
      basePath={`styles/${libraryId}/blueprint`} onChanged={onChanged} />}
  </section>;
}
