// The shopping list (docs/plans/WP-6.md, "List"): in walking order, a tap ticks, what
// is ticked moves down into the trolley. The rows themselves are derived by the port.
import { useMemo, useRef, useState } from 'react';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { AISLES } from '../../data/ingredients/lists.ts';
import { formatDate } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import type { Aisle, Id, ListItem } from '../../domain/types.ts';
import {
  Button,
  hideBar,
  LinkButton,
  Rows,
  Screen,
  Segments,
  Sheet,
  showBar,
  StateView,
} from '../base/index.ts';
import { currentPlans, openPlans, takenAlong, toFreeze } from '../model/deriveList.ts';
import { boughtActions } from '../model/inventory.ts';
import { weekStartOf } from '../model/logic.ts';
import { mealsFor, sectionsOf, type Section } from '../model/shopping.ts';
import { newId, usePort, useSnapshot, useToday } from '../port.ts';
import { StatusArea } from '../status/index.ts';
import { AddSheet } from './AddSheet.tsx';
import { useHeldList } from './held.ts';
import { plainName } from './ItemName.tsx';
import { useLinger } from './linger.ts';
import { ListRow } from './ListRow.tsx';
import { RowSheet } from './RowSheet.tsx';
import styles from './list.module.css';

type Tab = ListItem['list'];

function aisleName(id: Aisle | null): string {
  const aisle = AISLES.find((a) => a.id === id);
  if (!aisle) return t('ui.list.own');
  return getLang() === 'en' ? `${aisle.de} · ${aisle.en}` : aisle.de;
}

export function ListScreen() {
  const port = usePort();
  const today = useToday();
  const snapshot = useSnapshot((s) => s);
  const { ingredients, settings, plans, planInfo, stock, recipes } = snapshot;
  const { live, rows, stay, waiting, show, touched } = useHeldList();
  const [tab, setTab] = useState<Tab>('week');
  const [more, setMore] = useState<Id | null>(null);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const [trolleyOpen, setTrolleyOpen] = useState(false);
  const area = useRef<HTMLDivElement>(null);
  const { lingering, linger, settle } = useLinger(area);
  const freeze = useMemo(
    () => toFreeze(snapshot, stock, recipes, ingredients, today),
    [snapshot, stock, recipes, ingredients, today],
  );

  const ingredientOf = (item: ListItem) => ingredients.get(item.ingredientId ?? '');
  // A speciality item that is already on this trip is not offered a second time.
  const visible = rows.filter(
    (r) =>
      !r.finished &&
      !(
        r.list === 'stockUp' &&
        r.source === 'plan' &&
        !r.checked &&
        takenAlong(live, r.weekPlanId, r.ingredientId!).length > 0
      ),
  );
  // What was just ticked or unticked is still where it was.
  const isAway = (r: ListItem) => lingering.get(r.id) ?? (r.checked && !stay.has(r.id));
  const trolley = visible.filter(isAway);
  const inPlace = visible.filter((r) => !isAway(r));
  const stockUps = inPlace.filter((r) => r.list === 'stockUp');
  const current: Tab = tab === 'stockUp' && stockUps.length === 0 ? 'week' : tab;
  const here = inPlace.filter((r) => r.list === current);
  const sections = sectionsOf(here, plans, ingredients, settings.aisleOrder);
  const inCart = sectionsOf(trolley, plans, ingredients, settings.aisleOrder).flatMap((s) =>
    s.aisles.flatMap((a) => a.rows),
  );
  const ticked = live.filter((r) => r.checked && !r.finished);
  const inUse = currentPlans(snapshot);
  const firstPlan = openPlans(snapshot, today)[0];

  const tick = (item: ListItem, packs: ListItem['packs'] | null) => {
    const opId = newId();
    const name = plainName(item, ingredientOf(item));
    const message = t(packs ? 'ui.list.taken' : 'ui.list.putBack', { name });
    // The bar waits too: popping up at once, it would lie under the next tap.
    linger(item.id, isAway(item), { message, undo: opId });
    touched(item.id);
    void port.dispatch({ opId, kind: 'checkItem', itemId: item.id, packs });
  };

  const save = async (add: ListItem[], remove: Id[], message: string) => {
    settle(true);
    for (const id of [...add.map((r) => r.id), ...remove]) touched(id);
    const opId = newId();
    await port.dispatch({ opId, kind: 'saveItems', add, remove });
    showBar({ message, undo: opId });
  };

  /** A row of one's own, on the first open trip. */
  const manual = (patch: Partial<ListItem>): ListItem => ({
    id: newId(),
    ingredientId: null,
    text: '',
    packs: [],
    chain: null,
    list: current,
    checked: false,
    checkedPacks: null,
    finished: null,
    part: 1,
    neededGrams: null,
    source: 'manual',
    weekPlanId: firstPlan?.id ?? null,
    ...patch,
  });

  const takeAlong = async (item: ListItem) => {
    settle(true);
    const opId = newId();
    // The row it adds has this id.
    touched(opId);
    await port.dispatch({ opId, kind: 'addToTrip', itemId: item.id });
    showBar({ message: t('ui.list.toTripDone', { name: plainName(item, ingredientOf(item)) }), undo: opId });
  };

  /** "Done shopping": what is ticked becomes stock and leaves the list. */
  const finish = async (asked?: string) => {
    const chainOf = (row: ListItem) =>
      row.chain ?? planInfo.get(row.weekPlanId ?? '')?.chains[0] ?? settings.usualChain ?? asked ?? null;
    if (!asked && snapshot.shops.some((s) => s.isOn) && ticked.some((r) => chainOf(r) === null)) {
      setAsking(true);
      return;
    }
    setAsking(false);
    settle(true);
    for (const row of ticked) touched(row.id);
    const opId = newId();
    await port.dispatch({
      opId,
      kind: 'finishShopping',
      items: ticked.map((r) => ({ id: r.id, chain: chainOf(r) })),
      on: today,
      actions: boughtActions(ticked, ingredients, today),
    });
    showBar({ message: tn('ui.list.doneBar', ticked.length), undo: opId });
  };

  const row = (item: ListItem) => (
    <ListRow
      key={item.id}
      item={item}
      ingredient={ingredientOf(item)}
      freeze={freeze.has(item.id)}
      inTrolley={isAway(item)}
      onTick={(checked) => tick(item, checked ? item.packs : null)}
      onMore={() => {
        // The bar of the step before would take the room of the sheet.
        settle(true);
        hideBar();
        setMore(item.id);
      }}
      onTake={item.list === 'stockUp' && item.source === 'plan' ? () => void takeAlong(item) : undefined}
    />
  );

  // A week needs its heading only next to another one, or while it is still ahead.
  const weeks = new Set(sections.map((s) => s.weekStart));
  const thisWeek = weekStartOf(today, settings.shoppingWeekday);
  const headingOf = (section: Section) => {
    const later = section.weekStart !== null && section.weekStart > thisWeek;
    const week =
      weeks.size > 1 || later
        ? later
          ? t('ui.list.week', { day: formatDate(section.weekStart!, 'day') })
          : t('ui.list.missing')
        : null;
    const shop = snapshot.shops.find((s) => s.chain === section.chain)?.name ?? section.chain;
    return [week, shop].filter(Boolean).join(' · ');
  };

  const empty = visible.length === 0;
  const opened = more === null ? undefined : rows.find((r) => r.id === more);
  const openedPlan = opened && plans.find((p) => p.id === opened.weekPlanId);
  const meals =
    openedPlan && opened.ingredientId
      ? mealsFor(openedPlan, opened.ingredientId, recipes, ingredients, today)
      : [];

  return (
    <Screen
      title={t('ui.list')}
      actions={
        <>
          <div role="status">
            {waiting > 0 && <Button onClick={show}>{tn('ui.list.waiting', waiting)}</Button>}
          </div>
          <div className={styles.actions}>
            <Button
              onClick={() => {
                settle(true);
                hideBar();
                setAdding(true);
              }}
            >
              {t('ui.list.add')}
            </Button>
            {/* There from the start: a button that appears would move the rows. */}
            {!empty && (
              <Button variant="main" disabled={ticked.length === 0} onClick={() => void finish()}>
                {ticked.length ? t('ui.list.done', { n: ticked.length }) : t('ui.list.doneNone')}
              </Button>
            )}
          </div>
        </>
      }
    >
      <StatusArea />
      <SlotPanels place="ListHeader" props={{ weekStart: firstPlan?.weekStart ?? thisWeek }} />
      {stockUps.length > 0 && (
        <Segments<Tab>
          label={t('ui.list.tabs')}
          hideLabel
          value={current}
          onChange={setTab}
          options={[
            { value: 'week', label: t('ui.list.weekTab') },
            { value: 'stockUp', label: t('ui.list.stockUpTab', { n: stockUps.length }) },
          ]}
        />
      )}
      {empty &&
        (inUse.some((p) => p.weekStart >= thisWeek) ? (
          <StateView text={t('ui.list.empty')} />
        ) : (
          <StateView
            text={t('ui.list.noPlan')}
            action={<LinkButton to="/week">{t('ui.list.plan')}</LinkButton>}
          />
        ))}
      <div ref={area} className={styles.group}>
        {!empty && here.length === 0 && current === 'week' && (
          <p className={styles.note}>{t(trolley.length ? 'ui.list.allTaken' : 'ui.list.empty')}</p>
        )}
        {sections.map((section) => {
          const heading = headingOf(section);
          const Aisle = heading ? 'h3' : 'h2';
          return (
            <section key={`${section.weekStart}|${section.chain}`} className={styles.group}>
              {heading && <h2 className={styles.section}>{heading}</h2>}
              {section.aisles.map((aisle) => (
                <div key={aisle.aisle ?? 'own'} className={styles.group}>
                  <Aisle className={styles.aisle}>{aisleName(aisle.aisle)}</Aisle>
                  <Rows label={aisleName(aisle.aisle)}>{aisle.rows.map(row)}</Rows>
                </div>
              ))}
            </section>
          );
        })}
        {inCart.length > 0 && (
          <section className={styles.group}>
            <h2 className={styles.trolley}>
              <Button aria-expanded={trolleyOpen} onClick={() => setTrolleyOpen(!trolleyOpen)}>
                {t('ui.list.trolley', { n: inCart.length })}
                <span aria-hidden="true">{trolleyOpen ? '▴' : '▾'}</span>
              </Button>
            </h2>
            {trolleyOpen && <Rows label={t('ui.list.trolley', { n: inCart.length })}>{inCart.map(row)}</Rows>}
          </section>
        )}
      </div>

      <AddSheet
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(text) => void save([manual({ text })], [], t('ui.list.added', { name: text }))}
      />
      {opened && (
        <RowSheet
          key={opened.id}
          item={opened}
          ingredient={ingredientOf(opened)}
          meals={meals}
          recipes={recipes}
          onClose={() => setMore(null)}
          onTaken={(packs) => {
            setMore(null);
            tick(opened, packs);
          }}
          onText={(text) => {
            setMore(null);
            void save([{ ...opened, text }], [], t('ui.list.changed', { name: text }));
          }}
          onRemove={() => {
            setMore(null);
            const name = plainName(opened, ingredientOf(opened));
            void save([], [opened.id], t('ui.list.removed', { name }));
          }}
        />
      )}
      <Sheet open={asking} title={t('ui.list.whichShop')} onClose={() => setAsking(false)}>
        {snapshot.shops
          .filter((s) => s.isOn)
          .map((shop) => (
            <Button key={shop.chain} onClick={() => void finish(shop.chain)}>
              <bdi dir="auto">{shop.name}</bdi>
            </Button>
          ))}
      </Sheet>
    </Screen>
  );
}
