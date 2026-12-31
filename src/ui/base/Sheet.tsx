import { useEffect, useId, useRef, type ReactNode } from 'react';
import { t } from '../../i18n/index.ts';
import { useHasPort } from '../port.ts';
import { addSheet } from './bar.ts';
import { BarOutlet } from './BarOutlet.tsx';
import { Button } from './Button.tsx';
import styles from './base.module.css';

/** A bottom sheet on a native dialog: focus moves in and back, Escape and the backdrop close it. */
export function Sheet({
  open,
  title,
  onClose,
  footer,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  /** Buttons above "Close", kept in reach. */
  footer?: ReactNode;
  children?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const hasPort = useHasPort();

  useEffect(() => (open ? addSheet(titleId) : undefined), [open, titleId]);

  useEffect(() => {
    const dialog = ref.current;
    if (!open || !dialog) return;
    const before = document.activeElement;
    // jsdom has no showModal.
    if (dialog.showModal) dialog.showModal();
    else dialog.open = true;
    return () => {
      if (dialog.close) dialog.close();
      else dialog.open = false;
      if (before instanceof HTMLElement) before.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onClick={(event) => {
        if (event.target === ref.current) onClose();
      }}
    >
      <div className={styles.sheetTitle}>
        <h2 id={titleId}>{title}</h2>
      </div>
      <div className={styles.sheetBody}>{children}</div>
      <div className={styles.sheetFooter}>
        {footer}
        <Button onClick={onClose}>{t('ui.common.close')}</Button>
      </div>
      {/* Last, so that opening a sheet never puts the focus on "Undo". */}
      <div className={styles.sheetBar}>{hasPort && <BarOutlet sheet={titleId} />}</div>
    </dialog>
  );
}
