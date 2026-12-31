import type { ReactNode } from 'react';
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
  return (
    <div
      className={styles.undo}
      onFocus={() => onHold?.(true)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) onHold?.(false);
      }}
    >
      <p>{message}</p>
      {actions.map((action) => (
        <Button key={action.label} onClick={action.onClick}>
          {action.label}
        </Button>
      ))}
    </div>
  );
}
