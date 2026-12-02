'use client';

import { useEffect, useState } from 'react';
import { Dialog, DialogActions } from '../../components/dialog';
import { Icon, Spark } from '../../components/icons';
import { TextEditor } from '../../components/text-editor';
import { Button, Headline, JobStatus, Notice } from '../../components/ui';
import { POST_LIMIT, type Batch, type Draft, type Job } from '../../domain/types';
import { FREE_WRITING } from '../../domain/free-writing';
import { batchMutationPath } from '../../domain/batch-routes';
import { api } from '../studio/api';
import { useStudio } from '../studio/provider';
import styles from './posts.module.css';

export function Results({ batch, compose, openHistory }: { batch: Batch; compose: () => void; openHistory: () => void }) {
  const { job, start, setBatch, notify, studio } = useStudio();
  const [error, setError] = useState('');
  const [sending, setSending] = useState<number | null>(null);
  const [edit, setEdit] = useState<Draft | null>(null);
  const [copy, setCopy] = useState<Draft | null>(null);
  const [copied, setCopied] = useState<number | null>(null);
  const running = job?.batchId === batch.id ? job : null;
  const count = batch.drafts.length;
  const remaining = batch.targetCount - count;
  const generating = running?.kind === 'generate' ? running : null;

  useEffect(() => {
    if (copied === null) return;
    const timer = setTimeout(() => setCopied(null), 3500);
    return () => clearTimeout(timer);
  }, [copied]);

  const queue = async (slot: number) => {
    setSending(slot);
    setError('');
    try {
      start(await api<Job>(slot
        ? `${batchMutationPath(batch)}/drafts/${slot}/replace` : `${batchMutationPath(batch)}/complete`, 'POST', {}));
    } catch (err) { setError((err as Error).message); }
    finally { setSending(null); }
  };
  const copyDraft = async (draft: Draft) => {
    try {
      await navigator.clipboard.writeText(draft.text);
      setCopied(draft.slot);
      notify('Draf disalin.');
    } catch { setCopy(draft); }
  };

  return <section className="stack" aria-labelledby="results-heading">
    <div className={styles.resultHead} data-empty={!count}>
      {generating && <span className={`chip ${styles.progressTopic}`}>Topik · {batch.topic}</span>}
      <div className={`stack ${styles.resultContent}`}>
        <div className={`row ${styles.resultMeta}`}>
          {!!count && <span className="chip">Hasil</span>}
          <Button tone="ghost" className={styles.desktopNew} onClick={compose}>Topik baru</Button>
          <Button tone="ghost" className={styles.desktopHistory} icon="history" onClick={openHistory}>Riwayat</Button>
        </div>
        <div className="row"><Headline id="results-heading">{count === batch.targetCount ? `${count} draf siap`
          : count ? `${count} dari ${batch.targetCount} draf siap` : running ? 'Sedang membuat draf' : 'Draf belum siap'}</Headline>
          <Spark className={styles.spark} /></div>
        {!!count && studio?.mode === 'live' && <div><span className="chip"><Icon name="check" /> Diperiksa saat dibuat</span></div>}
      </div>
      <picture className={styles.resultArt}>
        {count > 0 && <source media="(max-width: 700px)" srcSet="/assets/mobile-results-girl.webp" />}
        <img src={count ? '/assets/results-girl.webp' : '/assets/notebook.webp'} alt="" />
      </picture>
      <div className={`row ${styles.resultTopic}`}>
        <span className="chip">Topik · {batch.topic}</span>
        <span className="chip">{batch.profiles.includes(FREE_WRITING) ? FREE_WRITING : `Gaya · ${batch.profiles.join(', ')}`}</span>
        {!!count && <Button tone="ghost" className={styles.mobileNew} onClick={compose}>Topik baru</Button>}
      </div>
    </div>
    <Notice>{error || (!running && batch.lastError)}</Notice>
    {!running && !count && <p className={`muted ${styles.mobileHint}`}>Topikmu tetap tersimpan.</p>}
    {generating && <JobStatus job={generating} />}
    {!running && remaining > 0 && <div className={styles.recovery}>
      <Button tone="primary" icon="refresh" disabled={!!job || sending !== null && sending !== 0}
        busy={sending === 0} onClick={() => void queue(0)}>{count ? `Lengkapi ${remaining} draf` : 'Coba lagi'}</Button>
      {!count && <Button tone="ghost" className={styles.mobileNew} onClick={compose}>Topik baru</Button>}
    </div>}
    {!!count && <div className={styles.resultList}>
      {batch.drafts.map((draft) => {
        const replacing = running?.kind === 'replace' && running.slot === draft.slot;
        return <article key={draft.slot} className={styles.draft}>
          <span className={`chip ${styles.number}`}>{draft.slot}</span>
          <div><p>{draft.text}</p>{batch.profiles.length > 1 && <small className="muted">{draft.profile}</small>}</div>
          <div className={styles.draftActions} data-replacing={replacing}>
            <Button tone="primary" icon="edit" disabled={!!job || sending !== null} onClick={() => setEdit(draft)}>Edit</Button>
            <Button icon={copied === draft.slot ? 'check' : 'copy'} onClick={() => void copyDraft(draft)}>Salin</Button>
            <Button icon="refresh" busy={sending === draft.slot || replacing}
              disabled={!!job || sending !== null} onClick={() => void queue(draft.slot)}>
              {replacing ? 'Mencari alternatif…' : 'Ganti'}
            </Button>
          </div>
        </article>;
      })}
    </div>}
    {!count && running && <div className="panel stack" aria-hidden>
      <div className={styles.skeleton} /><div className={styles.skeleton} />
    </div>}
    {edit && <TextEditor title="Edit draf" label="Isi postingan" initial={edit.text} max={POST_LIMIT}
      close={() => setEdit(null)} save={async (text) => {
        setBatch(await api<Batch>(`${batchMutationPath(batch)}/drafts/${edit.slot}`, 'PATCH', { text, previous: edit.text }));
        notify('Perubahan tersimpan.');
      }} />}
    {copy && <Dialog title="Salin draf" close={() => setCopy(null)}>
      <label className="label">Teks draf
        <textarea readOnly rows={6} value={copy.text} data-dialog-focus onFocus={(event) => event.target.select()} />
      </label>
      <p className="muted">Gunakan menu salin pada perangkatmu untuk menyalin teks yang dipilih.</p>
      <DialogActions><Button onClick={() => setCopy(null)}>Tutup panel</Button></DialogActions>
    </Dialog>}
  </section>;
}
