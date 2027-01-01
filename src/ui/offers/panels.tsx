// What the accepted comparison adds to other screens: the price of each row of the list, the sum
// above it, and on the week the way back to a comparison that runs or waits.
import { formatDate, formatMoney } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import type { Id, ListItem } from '../../domain/types.ts';
import { Button, LinkButton } from '../base/index.ts';
import { cardsOf, activeShops } from '../offer-entry/shops.ts';
import { useSnapshot, useToday, type Snapshot } from '../port.ts';
import { acceptedOf, priceDay, priceLines, type PricedLine } from './lines.ts';
import styles from './offers.module.css';
import { priceBook } from './prices.ts';
import { CheckPack, OfferProduct, useNotThisProduct } from './Product.tsx';
import { useSearch } from './search.ts';

/** Nothing for a plan that was not taken from a comparison. */
function priced(s: Snapshot, rows: readonly ListItem[], planId: Id, today: string): PricedLine[] {
  const row = s.acceptedWeeks.get(planId);
  const accepted = row && acceptedOf(row);
  const plan = s.plans.find((one) => one.id === planId);
  if (!accepted || !plan) return [];
  const all = s.list.filter((item) => item.weekPlanId === planId && !item.finished);
  return priceLines(
    rows,
    accepted,
    priceBook(s, today),
    s.offers,
    priceDay(plan.shoppingDay, all, today),
    cardsOf(activeShops(s.shops)),
  );
}

function useRow(itemId: Id): PricedLine | undefined {
  const today = useToday();
  return useSnapshot((s) => {
    const row = s.list.find((item) => item.id === itemId);
    return row?.weekPlanId ? priced(s, [row], row.weekPlanId, today)[0] : undefined;
  });
}

function priceText(line: PricedLine): string {
  const amount = formatMoney(line.cents);
  if (line.basis === 'offer') return t(line.about ? 'offers.row.offerAbout' : 'offers.row.offer', { amount });
  return t(line.basis === 'estimate' ? 'offers.row.estimate' : 'offers.row.known', { amount });
}

export function RowPrice({ itemId }: { itemId: Id }) {
  const line = useRow(itemId);
  const ingredients = useSnapshot((s) => s.ingredients);
  const ingredientId = useSnapshot((s) => s.list.find((item) => item.id === itemId)?.ingredientId);
  const offer = useSnapshot((s) => s.offers.find((one) => one.id === line?.offerId));
  if (!line) return null;
  const parts = [
    line.ended && t('offers.row.ended'),
    line.startsOn && t('offers.row.startsOn', { day: formatDate(line.startsOn, 'weekday') }),
    priceText(line),
    line.condition !== 'none' && t(`offers.row.${line.condition}`),
    line.fatUnknown && t('offers.row.fat', { food: ingredients.get(ingredientId ?? '')?.name.de ?? '' }),
  ].filter(Boolean);
  return (
    <span className={styles.price}>
      {parts.join(' · ')}
      {offer && (
        <>
          <OfferProduct offer={offer} />
          <CheckPack />
        </>
      )}
    </span>
  );
}

export const useHasPrice = ({ itemId }: { itemId: Id }): boolean => useRow(itemId) !== undefined;

/** In the row's "⋯": what the shop calls it, and the way to say that it is something else. */
export function RowOffer({ item }: { item: ListItem }) {
  const line = useRow(item.id);
  const offer = useSnapshot((s) => s.offers.find((one) => one.id === line?.offerId));
  const notThis = useNotThisProduct();
  if (!offer) return null;
  return (
    <div className={styles.block}>
      <p>
        <OfferProduct offer={offer} />
        <CheckPack />
      </p>
      <Button onClick={() => void notThis(offer)}>{t('offers.notThis')}</Button>
    </div>
  );
}

export const useHasOffer = ({ item }: { item: ListItem }): boolean => !!useRow(item.id)?.offerId;

/** The open rows of the week's list, over all accepted plans. */
function useTotal(): { cents: number; about: boolean } | null {
  const today = useToday();
  return useSnapshot((s) => {
    const open = s.list.filter((item) => item.list === 'week' && !item.checked && !item.finished);
    const plans = [...new Set(open.flatMap((item) => item.weekPlanId ?? []))];
    const lines = plans.flatMap((planId) =>
      priced(
        s,
        open.filter((item) => item.weekPlanId === planId),
        planId,
        today,
      ),
    );
    if (!lines.length) return null;
    return {
      cents: lines.reduce((sum, line) => sum + line.cents, 0),
      about: lines.some((line) => line.about),
    };
  });
}

export function ListTotal() {
  const total = useTotal();
  if (!total) return null;
  return <p>{t(total.about ? 'offers.totalAbout' : 'offers.total', { amount: formatMoney(total.cents) })}</p>;
}

export const useHasTotal = (): boolean => useTotal() !== null;

export function SearchCard() {
  const { state } = useSearch();
  if (state === 'idle') return null;
  return (
    <div className={styles.block}>
      <p role="status">{t(state === 'running' ? 'offers.card.running' : 'offers.card.ready')}</p>
      <LinkButton to="/offers">{t('offers.card.show')}</LinkButton>
    </div>
  );
}

export const useHasSearch = (): boolean => useSearch().state !== 'idle';
