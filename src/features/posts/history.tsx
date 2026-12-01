'use client';

import { useState } from 'react';
import { Dialog, DialogActions } from '../../components/dialog';
import { Icon } from '../../components/icons';
import { Button, Notice, Spinner } from '../../components/ui';
import type { Batch, HistoryEntry } from '../../domain/types';
import { api } from '../studio/api';
import styles from './posts.module.css';

const dates = new Intl.DateTimeFormat('id-ID', { dateStyle: 'long' });
const times = new Intl.DateTimeFormat('id-ID', { timeStyle: 'short' });

function groupHistory(entries: HistoryEntry[], today: Date) {
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  const todayLabel = dates.format(today);
  const yesterdayLabel = dates.format(yesterday);
  const groups = new Map<string, HistoryEntry[]>();
  for (const entry of entries) {
    const date = dates.format(new Date(entry.createdAt));
    const label = date === todayLabel ? 'Hari ini' : date === yesterdayLabel ? 'Kemarin' : date;
    const group = groups.get(label);
    if (group) group.push(entry);
    else groups.set(label, [entry]);
  }
  return [...groups];
}

export function History({ entries, close, select }: {
  entries: HistoryEntry[]; close: () => void; select: (batch: Batch) => void;
}) {
  const [loading, setLoading] = useState<number | null>(null);
  const [error, setError] = useState('');
  return <Dialog title="Riwayat" close={() => { if (!loading) close(); }}>
    <Notice>{error}</Notice>
    {!entries.length && <>
      <div className={styles.emptyHistory}><Icon name="history" /><strong>Belum ada riwayat draf.</strong></div>
      <DialogActions><Button onClick={close}>Tutup panel</Button></DialogActions>
    </>}
    {groupHistory(entries, new Date()).map(([label, group]) => <section className={styles.historyGroup} key={label}>
      <h3>{label}</h3>
      {group.map(({ id, topic, count, createdAt }) => <button type="button" key={id}
        className={styles.historyItem} disabled={loading !== null}
        onClick={async () => {
          setLoading(id);
          setError('');
          try { select(await api<Batch>(`batches/${id}`)); }
          catch (err) { setError((err as Error).message); }
          finally { setLoading(null); }
        }}>
        <strong>{topic}</strong>{loading === id ? <Spinner /> : <Icon name="next" />}
        <small className="muted">{count} draf · {times.format(new Date(createdAt))}</small>
      </button>)}
    </section>)}
  </Dialog>;
}
