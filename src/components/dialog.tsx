'use client';

import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './ui';
import styles from './dialog.module.css';

export function Dialog({ title, close, drawer = true, children }: {
  title: string; close: () => void; drawer?: boolean; children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const id = useId();
  useEffect(() => {
    const dialog = ref.current!;
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const viewport = window.visualViewport;
    const resize = () => {
      if (!viewport) return;
      dialog.style.setProperty('--dialog-viewport', `${viewport.height}px`);
      dialog.style.setProperty('--dialog-bottom', `${Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop)}px`);
    };
    dialog.showModal();
    dialog.querySelector<HTMLElement>('[data-dialog-focus]')?.focus({ preventScroll: true });
    resize();
    viewport?.addEventListener('resize', resize);
    viewport?.addEventListener('scroll', resize);
    return () => {
      viewport?.removeEventListener('resize', resize);
      viewport?.removeEventListener('scroll', resize);
      dialog.close();
      before?.focus({ preventScroll: true });
    };
  }, []);

  return <dialog ref={ref} className={`${styles.dialog} ${drawer ? styles.drawer : ''}`} aria-labelledby={id}
    onCancel={(event) => { event.preventDefault(); close(); }}
    onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className={`stack ${styles.inner}`}>
      <div className={`row between ${styles.title}`}>
        <h2 id={id}>{title}</h2>
        <Button tone="ghost" icon="close" aria-label="Tutup" onClick={close} />
      </div>
      {children}
    </div>
  </dialog>;
}

export function DialogActions({ children }: { children: ReactNode }) {
  return <div className={`row ${styles.actions}`}>{children}</div>;
}
