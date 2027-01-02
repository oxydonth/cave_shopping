import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { noteBarLeaving } from './bar.ts';
import { Button } from './Button.tsx';
import styles from './base.module.css';

export interface BarAction {
  label: string;
  onClick: () => void;
}

export function UndoBar({
  message,
  actions = [],
  onHold,
}: {
  message: ReactNode;
  actions?: readonly BarAction[];
  /** `true` while something in the bar has the focus. */
  onHold?: (held: boolean) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = ref.current!;
    return () => noteBarLeaving(bar);
  }, []);
  return (
    <div
      ref={ref}
      className={styles.undo}
      data-many={actions.length > 1 || undefined}
      onFocus={() => onHold?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onHold?.(false);
      }}
    >
      <p>{message}</p>
      {/* Together: the two never stand one beside the text and one under it. */}
      {actions.length > 0 && (
        <span className={styles.barActions}>
          {actions.map((action) => (
            <Button key={action.label} onClick={action.onClick}>
              {action.label}
            </Button>
          ))}
        </span>
      )}
    </div>
  );
}
