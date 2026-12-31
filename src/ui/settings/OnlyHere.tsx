// What may be only on this phone, what would help, and both copies to save first.
import { t, tn } from '../../i18n/index.ts';
import { Button, LinkButton } from '../base/index.ts';
import { statusPath } from '../paths.ts';
import { useSnapshot } from '../port.ts';
import { LastSync } from '../status/LastSync.tsx';
import type { Left } from './left.ts';
import styles from './settings.module.css';
import { useCopy } from './useCopy.ts';

export type Copy = ReturnType<typeof useCopy>;

export function CopyButton({ copy }: { copy: Copy }) {
  return (
    <>
      <Button disabled={copy.busy} onClick={copy.copy}>
        {t(copy.kind === 'all' ? 'ui.settings.export' : 'ui.settings.exportOwn')}
      </Button>
      {copy.failed && (
        <p role="alert" className={styles.error}>
          {t('ui.settings.exportFailed')}
        </p>
      )}
    </>
  );
}

/** The household's file holds nobody's weight, so there are two. */
export function Copies({ all, own }: { all: Copy; own: Copy }) {
  const me = useSnapshot((s) => s.me);
  return (
    <>
      <CopyButton copy={all} />
      {me !== null && <CopyButton copy={own} />}
    </>
  );
}

/** One sentence for each thing that is so. */
export function Facts({ left }: { left: Left }) {
  const server = <p>{t(`ui.settings.left.${left.server}`)}</p>;
  // "Everything else" follows what it is not.
  const rest = left.server === 'all';
  return (
    <>
      {!rest && server}
      {left.server === 'unsure' && <LastSync />}
      {left.own && <p>{t('ui.settings.left.own')}</p>}
      {left.unsent > 0 && <p>{tn('ui.settings.left.unsent', left.unsent)}</p>}
      {rest && server}
    </>
  );
}

export function Help({ left }: { left: Left }) {
  const card = !['never', 'wait'].includes(left.help);
  return (
    <>
      <p>{t(`ui.settings.help.${left.help}`)}</p>
      {card && (
        <LinkButton variant="quiet" to={statusPath('settings')}>
          {t('ui.status')}
        </LinkButton>
      )}
    </>
  );
}
