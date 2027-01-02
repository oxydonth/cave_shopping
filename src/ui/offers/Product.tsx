// Wherever a price comes from an offer, the shop's own words stand beside our food: the matching of
// offers can be wrong, and people must be able to see it and say so.
import type { Offer } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { usePort, useSnapshot } from '../port.ts';
import { save } from '../week/index.ts';
import { productText } from './lines.ts';
import styles from './offers.module.css';
import { decide } from './questions.ts';

export function OfferProduct({ offer }: { offer: Offer }) {
  return <span className={styles.line}>{t('offers.product', { product: productText(offer) })}</span>;
}

/** Where somebody may not eat something, the pack on the shelf has the last word. */
export function CheckPack() {
  const isNeeded = useSnapshot((s) =>
    s.people.some((person) => person.excludedLabels.length > 0 || !!person.lactoseFree),
  );
  return isNeeded ? <strong className={styles.line}>{t('offers.checkPack')}</strong> : null;
}

/** With Undo; `false` if it was not saved. */
export function useNotThisProduct(): (offer: Offer) => Promise<boolean> {
  const port = usePort();
  const me = useSnapshot((s) => s.me);
  return (offer) => save(port, { kind: 'rows', puts: [decide(offer, null, me)] }, t('offers.notThisDone'));
}
