'use client';

import { useState } from 'react';
import { Dialog, DialogActions } from '../../components/dialog';
import { TextEditor } from '../../components/text-editor';
import { Button, Notice } from '../../components/ui';
import { length, splitExamples } from '../../domain/text';
import type { Example } from '../../domain/types';
import { api } from '../studio/api';
import { useStudio } from '../studio/provider';
import styles from './styles.module.css';

type Modal = { type: 'paste' } | { type: 'edit' | 'delete'; example: Example };
export function Examples({ examples, basePath, onChanged, single = false }: {
  examples: Example[]; basePath: `styles/${number}/examples`; onChanged?: () => Promise<unknown>; single?: boolean;
}) {
  const { refresh, notify } = useStudio();
  const [modal, setModal] = useState<Modal | null>(null);
  const [paste, setPaste] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [multiple, setMultiple] = useState(!single);
  const items = multiple ? splitExamples(paste) : paste.trim() ? [paste.trim()] : [];
  const changed = onChanged ?? refresh;
  const invalid = items.some((text) => length(text) > 2000) ? 'Maksimum 2.000 karakter per contoh.'
    : items.length > 200 ? 'Maksimum 200 contoh sekaligus.' : '';
  const open = (dialog: Modal) => { setError(''); setModal(dialog); };
  const close = () => { if (!busy) setModal(null); };

  return <>
    {!examples.length ? <section className={`panel stack ${styles.empty}`}>
      <img className={styles.art} src="/assets/paper.webp" alt="" />
      <h2>Belum ada contoh</h2>
      <p className="muted">Tambahkan utas yang gayanya kamu suka.</p>
      <Button tone="primary" icon="plus" onClick={() => open({ type: 'paste' })}>Tambah Contoh</Button>
    </section> : <section className={`panel stack ${styles.library}`} aria-label="Pustaka contoh">
      <div className="row between"><h2>{examples.length} contoh</h2>
        <Button tone="primary" icon="plus" onClick={() => open({ type: 'paste' })}>Tambah Contoh</Button></div>
      {examples.map((example) => <article className={styles.reference} key={example.id}>
        <p>{example.text}</p>
        <div className={styles.referenceActions}>
          <Button icon="edit" onClick={() => open({ type: 'edit', example })}>Edit</Button>
          <Button icon="delete" tone="ghost" onClick={() => open({ type: 'delete', example })}>Hapus</Button>
        </div>
      </article>)}
    </section>}
    {modal?.type === 'paste' && <Dialog title="Tambah contoh" close={close}>
      <form className="stack" onSubmit={async (event) => {
        event.preventDefault();
        if (busy) return;
        setBusy(true);
        setError('');
        try {
          const data = await api<{ added: number; skipped: number }>(basePath, 'POST', { items });
          await changed();
          setPaste('');
          setModal(null);
          notify(`${data.added} contoh disimpan${data.skipped ? `, ${data.skipped} dilewati` : ''}.`);
        } catch (err) { setError((err as Error).message); }
        finally { setBusy(false); }
      }}>
        {single && <label className="label">Cara menambahkan
          <select className={styles.importControl} value={multiple ? 'multiple' : 'single'} onChange={event => setMultiple(event.target.value === 'multiple')}>
            <option value="single">Satu utas, pertahankan semua baris</option>
            <option value="multiple">Beberapa utas, pisahkan dengan ---</option>
          </select>
        </label>}
        <label className="label">{multiple ? 'Tempel beberapa utas' : 'Teks utas referensi'}
          <textarea rows={6} value={paste} onChange={(event) => setPaste(event.target.value)}
            placeholder="Tempel teks utas di sini…" />
        </label>
        <p className="muted">{multiple ? 'Pisahkan utas dengan baris berisi tiga tanda hubung (---) agar baris kosong di dalam utas tetap utuh. Tanpa ---, baris kosong menjadi pemisah. Periksa jumlah dan pratinjau sebelum menyimpan.' : 'Baris kosong di dalam utas tetap disimpan sebagai bagian dari satu referensi.'}</p>
        {single && <label className="label">Impor berkas teks
          <input className={styles.importControl} type="file" accept=".txt,text/plain" onChange={async event => {
            const file = event.target.files?.[0];
            if (!file) return;
            if (file.size > 1_000_000 || !file.name.toLowerCase().endsWith('.txt')) { setError('Gunakan berkas .txt maksimal 1 MB.'); return; }
            try { setPaste(await file.text()); setError(''); } catch { setError('Berkas belum bisa dibaca.'); }
            event.target.value = '';
          }} />
        </label>}
        {!!items.length && <><p><strong>{items.length} contoh terdeteksi</strong></p>
          <ol className={styles.pastePreview}>{items.slice(0, 4).map((text, index) =>
            <li key={index}>{text.length > 180 ? `${text.slice(0, 180)}…` : text}</li>)}</ol></>}
        <Notice>{invalid || error}</Notice>
        <DialogActions><Button tone="ghost" disabled={busy} onClick={close}>Tutup panel</Button>
          <Button type="submit" tone="primary" busy={busy} disabled={!items.length || !!invalid}>
            {items.length ? `Simpan ${items.length} contoh` : 'Simpan contoh'}</Button></DialogActions>
      </form>
    </Dialog>}
    {modal?.type === 'edit' && <TextEditor title="Edit contoh" label="Isi utas" initial={modal.example.text}
      max={2000} close={close} save={async (text) => {
        await api(`${basePath}/${modal.example.id}`, 'PATCH', { text, revision: modal.example.revision });
        await changed();
        notify('Contoh diperbarui.');
      }} />}
    {modal?.type === 'delete' && <Dialog title="Hapus contoh ini?" drawer={false} close={close}>
      <p>Contoh dikeluarkan dari pustaka untuk analisis berikutnya.</p>
      <Notice>{error}</Notice>
      <DialogActions><Button disabled={busy} onClick={close}>Batal</Button>
        <Button tone="primary" busy={busy} onClick={async () => {
          setBusy(true);
          setError('');
          try {
            await api(`${basePath}/${modal.example.id}`, 'DELETE', { revision: modal.example.revision });
            await changed();
            setModal(null);
            notify('Contoh dihapus.');
          } catch (err) { setError((err as Error).message); }
          finally { setBusy(false); }
        }}>Hapus</Button>
      </DialogActions>
    </Dialog>}
  </>;
}
