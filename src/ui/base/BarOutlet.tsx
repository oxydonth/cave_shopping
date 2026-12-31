import { useEffect, useState } from 'react';
import { t } from '../../i18n/index.ts';
import { newId, UndoRefused, usePort } from '../port.ts';
import { BAR_MS, hideBar, showBar, useBar, useTopSheet } from './bar.ts';
import { UndoBar } from './UndoBar.tsx';

/**
 * Part of `<Screen>` and `<Sheet>`; only the one on top shows the bar. The live
 * region is always there, so that a new message is read out.
 */
export function BarOutlet({ sheet = null }: { sheet?: string | null }) {
  const current = useBar();
  const bar = useTopSheet() === sheet ? current : null;
  const port = usePort();
  const [held, setHeld] = useState(false);

  useEffect(() => {
    if (!bar || held) return;
    const timer = setTimeout(hideBar, BAR_MS);
    return () => clearTimeout(timer);
  }, [bar, held]);

  const undo = (of: string) => {
    setHeld(false);
    hideBar();
    port.dispatch({ opId: newId(), kind: 'undo', of }).catch((error: unknown) => {
      if (!(error instanceof UndoRefused)) throw error;
      showBar({ message: t('ui.common.undoRefused') });
    });
  };

  const actions = bar?.undo
    ? [...(bar.actions ?? []), { label: t('ui.common.undo'), onClick: () => undo(bar.undo!) }]
    : bar?.actions;

  return (
    <div role="status">{bar && <UndoBar message={bar.message} actions={actions} onHold={setHeld} />}</div>
  );
}
