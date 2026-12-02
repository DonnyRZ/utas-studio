'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from '../../components/icons';
import { useStudio } from './provider';
import { InstallApp } from '../install/install-app';
import styles from './header.module.css';

export function Header() {
  const path = usePathname();
  const { studio, setHistoryOpen } = useStudio();
  return <header className={styles.header}><div className={styles.inner}>
    <Link href="/" className={styles.brand}><img src="/assets/logo.svg" alt="" width={42} height={42} />Utas Studio</Link>
    <nav aria-label="Navigasi utama" className={styles.nav}>
      <Link href="/" aria-current={path === '/' ? 'page' : undefined}>
        <span className={styles.tabIcon}><Icon name="edit" /></span>Buat Postingan
      </Link>
      <Link href="/gaya" aria-current={path === '/gaya' ? 'page' : undefined} onClick={() => setHistoryOpen(false)}>
        <span className={styles.tabIcon}><Icon name="pages" /></span>Gaya Penulisan
      </Link>
    </nav>
    <InstallApp />
    {studio?.mode === 'demo' && <span className={styles.mode}>Mode demo</span>}
    {path === '/' && studio && <button type="button" className={styles.history} aria-label="Riwayat"
      onClick={() => setHistoryOpen(true)}><Icon name="history" /></button>}
  </div></header>;
}
