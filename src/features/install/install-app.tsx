'use client';

import { useEffect, useRef, useState } from 'react';
import { Dialog } from '../../components/dialog';
import { Button, Notice } from '../../components/ui';
import styles from './install.module.css';

type InstallPrompt = Event & {
  prompt: () => Promise<unknown>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
};
type InstallNavigator = Navigator & { standalone?: boolean; install?: () => Promise<unknown> };

const appModes = ['standalone', 'fullscreen', 'window-controls-overlay'];

export function InstallApp() {
  const [mode, setMode] = useState<'unknown' | 'browser' | 'app'>('unknown');
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState('');
  const prompt = useRef<InstallPrompt | null>(null);
  const requesting = useRef(false);

  useEffect(() => {
    const media = appModes.map(value => matchMedia(`(display-mode: ${value})`));
    const nativeInstall = () => typeof (navigator as InstallNavigator).install === 'function';
    const update = () => {
      const app = media.some(query => query.matches) || (navigator as InstallNavigator).standalone === true;
      setMode(app ? 'app' : 'browser');
      setAvailable(nativeInstall() || prompt.current !== null);
      if (app) setOpen(false);
    };
    const offer = (event: Event) => {
      event.preventDefault();
      prompt.current = event as InstallPrompt;
      setAvailable(true);
    };
    const installed = () => {
      prompt.current = null;
      setAvailable(nativeInstall());
      // Installing does not turn this existing browser window into an app window.
      setMessage('Pemasangan diterima. Tutup jendela ini, lalu buka Utas Studio dari ikon aplikasinya.');
      update();
    };
    update();
    media.forEach(query => query.addEventListener('change', update));
    window.addEventListener('beforeinstallprompt', offer);
    window.addEventListener('appinstalled', installed);
    return () => {
      media.forEach(query => query.removeEventListener('change', update));
      window.removeEventListener('beforeinstallprompt', offer);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  if (mode !== 'browser') return null;
  return <>
    <Button tone="ghost" className={styles.entry} onClick={() => setOpen(true)}>Tampilan aplikasi</Button>
    {open && <Dialog title="Buka tanpa bilah browser" close={() => setOpen(false)} drawer={false}>
      <p>Jendela ini masih dibuka dengan tampilan browser. Tampilan aplikasi memakai jendela tersendiri, dengan header Utas Studio langsung di bawah status bar HP.</p>
      {available ? <Button tone="blue" aria-disabled={pending} aria-busy={pending || undefined} onClick={async () => {
        if (requesting.current) return;
        const native = navigator as InstallNavigator;
        const offer = prompt.current;
        const supportsNative = typeof native.install === 'function';
        if (!supportsNative && !offer) return;
        requesting.current = true;
        setPending(true);
        setMessage('');
        try {
          if (supportsNative) {
            // Call synchronously from this user gesture, including when Chrome can open an installed app.
            await native.install!();
            setMessage('Permintaan ke Chrome selesai. Buka Utas Studio dari ikon aplikasinya, lalu periksa apakah bilah browser sudah hilang.');
          } else if (offer) {
            prompt.current = null;
            setAvailable(false);
            await offer.prompt();
            const choice = await offer.userChoice;
            setMessage(choice.outcome === 'accepted'
              ? 'Pemasangan diterima. Tutup jendela ini, lalu buka Utas Studio dari ikon aplikasinya.'
              : 'Pemasangan dibatalkan. Anda tetap dapat menggunakan Utas Studio di browser.');
          }
        } catch (error) {
          setMessage(error instanceof Error && error.name === 'AbortError'
            ? 'Pemasangan dibatalkan atau belum dapat diselesaikan oleh Chrome.'
            : 'Chrome belum dapat membuka pemasangan. Coba lagi melalui menu Chrome.');
        } finally {
          requesting.current = false;
          setPending(false);
        }
      }}>{pending ? 'Menunggu Chrome…' : 'Pasang atau buka aplikasi'}</Button> :
        <p>Jika dialog pemasangan belum tersedia, buka situs ini di tab Chrome biasa, gunakan menu ⋮ → Instal aplikasi, lalu konfirmasikan pemasangan.</p>}
      <Notice info>{message}</Notice>
      <div className={styles.help}>
        <strong>Ikon lama masih menampilkan URL?</strong>
        <p>Tekan lama ikon lama dan buka Info aplikasi. Pilih Uninstal hanya jika nama aplikasinya Utas Studio. Jika ikon itu hanya pintasan, hapus pintasannya. Lalu pasang kembali melalui Chrome dan buka ikon yang baru.</p>
        <p>Jika bilah tetap ada setelah langkah tersebut, pemasangan di perangkat masih perlu diperiksa. Halaman web tidak dapat menghapus bilah milik Chrome secara langsung.</p>
      </div>
    </Dialog>}
  </>;
}
