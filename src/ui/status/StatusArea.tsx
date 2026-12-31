// What the week and the list say about the state of things. One line above the buttons,
// so that no row moves and nothing is covered; it leads to the page that explains it.
import { t, tn, type MessageKey } from '../../i18n/index.ts';
import { LinkButton, SyncLabel } from '../base/index.ts';
import { statusPath, type StatusFrom } from '../paths.ts';
import { usePort, useSnapshot, useToday, type SyncState } from '../port.ts';
import { useHeldSync } from './held.ts';
import { useRead } from './read.ts';
import { statesOf, type StateId } from './states.ts';
import styles from './status.module.css';

const label = (id: StateId, { unsent, rejected }: SyncState): string => {
  if (id === 'rejected') return tn('ui.status.rejected', rejected);
  const text = t(`ui.status.${id}` as MessageKey);
  return id === 'full' && unsent > 0 ? `${text} · ${tn('ui.common.waiting', unsent)}` : text;
};

/** What the line says, for `useKeepPlace`: rows stay in place as it comes and goes. */
export function useStatusLine(from: StatusFrom): StateId | undefined {
  const read = useRead(usePort());
  const sync = useHeldSync();
  const listOutOfDate = useSnapshot((s) => s.listOutOfDate);
  // The week has its own card for two plans.
  return statesOf({ sync, listOutOfDate }, read).find((id) => !(from === 'week' && id === 'twoPlans'));
}

/** For the `actions` of a page. */
export function SyncStatus({ from }: { from: StatusFrom }) {
  const today = useToday();
  const sync = useHeldSync();
  const id = useStatusLine(from);
  if (!id) return null;
  if (id === 'offline' || id === 'unreachable' || id === 'restored')
    return <SyncLabel sync={sync} today={today} />;
  return (
    <LinkButton variant="quiet" className={styles.line} to={statusPath(from)}>
      {label(id, sync)}
    </LinkButton>
  );
}
