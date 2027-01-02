// The shopping list (docs/plans/WP-6.md, "List"): in walking order, a tap ticks, and
// taps again to take it back. A
// ticked row stays where it is while the page is open; who comes back finds it in the
// trolley at the end. The rows themselves are derived by the port.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SlotPanels } from '../../app/SlotPanels.tsx';
import { AISLES } from '../../data/ingredients/lists.ts';
import { formatDate } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import type { Aisle, Id, Ingredient, ListItem, Write } from '../../domain/types.ts';
import {
  Button,
  Card,
  hideBar,
  LinkButton,
  Rows,
  Screen,
  Segments,
  Sheet,
  showBar,
  StateView,
} from '../base/index.ts';
import { useBar } from '../base/bar.ts';
import { useKeepPlace } from '../base/keepPlace.ts';
import { AffectedDishes } from '../foods/index.ts';
import { useAffected } from '../model/affected.ts';
import { currentPlans, packsOf, openPlans, takenAlong, toFreeze } from '../model/deriveList.ts';
import { boughtActions } from '../model/inventory.ts';
import { weekStartOf } from '../model/logic.ts';
import { toCheckOnList } from '../model/lactose.ts';
import { gotLactoseFree, potsWith, takeOrdinary, tookOrdinary } from '../model/ordinary.ts';
import { mealsFor, sectionsOf, type Section } from '../model/shopping.ts';
import { newId, usePort, useSnapshot, useToday, type Change, type Snapshot } from '../port.ts';
import { gapsOf } from '../model/fixWeek.ts';
import { unknownMeals } from '../model/unknown.ts';
import { FixCards } from '../week/index.ts';
import { SyncStatus, UnknownDishes, useStatusLine } from '../status/index.ts';
import { AddSheet } from './AddSheet.tsx';
import { amounts, useHeldList } from './held.ts';
import { plainName } from './ItemName.tsx';
import { useTapGuard } from './guard.ts';
import { ListRow } from './ListRow.tsx';
import { RowSheet } from './RowSheet.tsx';
import styles from './list.module.css';

type Tab = ListItem['list'];

function aisleName(id: Aisle | null): string {
  const aisle = AISLES.find((a) => a.id === id);
  if (!aisle) return t('ui.list.own');
  return getLang() === 'en' ? `${aisle.de} · ${aisle.en}` : aisle.de;
}

/** The food of a row on its list, whichever part of it the row is. */
const restOf = (r: ListItem) => `${r.weekPlanId}|${r.list}|${r.ingredientId}`;

export function ListScreen() {
  const port = usePort();
  const today = useToday();
  const snapshot = useSnapshot((s) => s);
  const { ingredients, settings, plans, planInfo, stock, recipes } = snapshot;
  const { live, rows: held, waiting, show, touched } = useHeldList();
  const [tab, setTab] = useState<Tab>('week');
  const [more, setMore] = useState<Id | null>(null);
  const [adding, setAdding] = useState(false);
  const [asking, setAsking] = useState(false);
  const [trolleyOpen, setTrolleyOpen] = useState(false);
  // What was ticked before the page was opened; nothing moves there while it is open.
  const [away, setAway] = useState(
    () =>
      new Set(
        port
          .getSnapshot()
          .list.filter((r) => r.checked && !r.finished)
          .map((r) => r.id),
      ),
  );
  // Unticked here, in the trolley: it stays where the finger is.
  const [putBack, setPutBack] = useState<ReadonlySet<Id>>(new Set());
  // Unticked on the other phone: it waits behind "Show" like its other changes.
  const returned = live.filter((r) => away.has(r.id) && !r.checked && !r.finished && !putBack.has(r.id));
  // While changes wait, no row comes that was not there, also not one that an own
  // tick brings along. `mine`: rows added here, and food taken less of here.
  const [seen, setSeen] = useState(() => new Set(port.getSnapshot().list.map((r) => r.id)));
  const [mine, setMine] = useState<ReadonlySet<string>>(new Set());
  // Dishes that somebody must not eat or whose food may be missing, and meals without one: news of
  // them waits as well, as their cards stand above the rows.
  const affected = useAffected();
  const cardsNow = {
    affected,
    unknown: unknownMeals(snapshot, openPlans(snapshot, today), today),
    gaps: openPlans(snapshot, today).flatMap((plan) => gapsOf(snapshot, plan, today)),
    // A line at a row, which would make it taller under a finger.
    check: toCheckOnList(snapshot),
  };
  // `null` once "Fix" has done its work here: that is no news of the other phone.
  const [heldCards, setCards] = useState<typeof cardsNow | null>(cardsNow);
  if (heldCards === null) setCards(cardsNow);
  const cards = heldCards ?? cardsNow;
  const newCards = JSON.stringify(cards) !== JSON.stringify(cardsNow);
  const frozen = waiting + returned.length > 0;
  const rows = frozen ? held.filter((r) => seen.has(r.id) || mine.has(r.id) || mine.has(restOf(r))) : held;
  if (!frozen && rows.some((r) => !seen.has(r.id))) setSeen(new Set([...seen, ...rows.map((r) => r.id)]));
  const changes = waiting + returned.length + (held.length - rows.length) + Number(newCards);
  const keep = (key: string) => setMine((keys) => new Set(keys).add(key));
  const showAll = () => {
    show();
    setCards(cardsNow);
    setAway((ids) => new Set([...ids].filter((id) => !returned.some((r) => r.id === id))));
  };
  // After "Done shopping" its button is off: the keyboard goes to the one beside it.
  const [finished, setFinished] = useState(0);
  const buttons = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const at = document.activeElement;
    if (finished && (at === document.body || buttons.current?.contains(at))) {
      buttons.current?.querySelector('button')?.focus();
    }
  }, [finished]);
  const freeze = useMemo(
    () => toFreeze(snapshot, stock, recipes, ingredients, today),
    [snapshot, stock, recipes, ingredients, today],
  );

  const ingredientOf = (item: ListItem) => ingredients.get(item.ingredientId ?? '');
  // A speciality item that is already on this trip is not offered a second time.
  const onList = (among: ListItem[]) => (r: ListItem) =>
    !r.finished &&
    !(
      r.list === 'stockUp' &&
      r.source === 'plan' &&
      !r.checked &&
      takenAlong(among, r.weekPlanId, r.ingredientId!).length > 0
    );
  // Among the rows shown: what the other phone took along waits like the rest.
  const visible = rows.filter(onList(rows));
  /** Still to take, the rows behind "Show" included. */
  const open = live.filter((r) => !r.checked && onList(live)(r));
  const trolley = visible.filter((r) => away.has(r.id));
  const inPlace = visible.filter((r) => !away.has(r.id));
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

  /** What is being stored now: a second tap on the same thing does nothing. */
  const pending = useRef(new Set<string>());
  /** The bar says what is stored, so it comes afterwards; `false`: not stored. */
  const store = async (what: string, change: Change, message?: string): Promise<boolean> => {
    if (pending.current.has(what)) return false;
    pending.current.add(what);
    try {
      await port.dispatch(change);
      if (message) showBar({ message, undo: change.opId });
      return true;
    } catch (error) {
      console.error(error);
      showBar({ message: t('ui.list.notSaved') });
      return false;
    } finally {
      pending.current.delete(what);
    }
  };

  /** No bar: a second tap on the row takes it back. A changed amount is told of. */
  const tick = (item: ListItem, packs: ListItem['packs'] | null, message?: string) => {
    // A row the other phone changed keeps its look; one it removed goes.
    if (!live.some((r) => r.id === item.id)) touched(item.id);
    setPutBack((ids) => {
      const next = new Set(ids);
      if (packs) next.delete(item.id);
      else next.add(item.id);
      return next;
    });
    void store(item.id, { opId: newId(), kind: 'checkItem', itemId: item.id, packs }, message);
  };

  const save = (add: ListItem[], remove: Id[], message: string) => {
    for (const id of [...add.map((r) => r.id), ...remove]) touched(id);
    for (const { id } of add) keep(id);
    const opId = newId();
    return store(opId, { opId, kind: 'saveItems', add, remove }, message);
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

  const takeAlong = (item: ListItem) => {
    const opId = newId();
    // The row it adds has this id.
    keep(opId);
    const message = t('ui.list.toTripDone', { name: plainName(item, ingredientOf(item)) });
    void store(`take|${item.id}`, { opId, kind: 'addToTrip', itemId: item.id }, message);
  };

  /** The ordinary one taken for a row, or the lactose-free one had after all: one edit with its Undo. */
  const changePots = (
    item: ListItem,
    writes: (s: Snapshot) => { puts: Write[]; listed?: Write[] },
    message: string,
  ) => {
    setMore(null);
    touched(item.id);
    // The row of the other one comes with this tap, and may show.
    const food = ingredientOf(item);
    keep(restOf({ ...item, ingredientId: food?.versionOf ?? item.ingredientId }));
    const opId = newId();
    // The card of the dishes that no longer fit comes with it: no news to be fetched.
    const change: Change = { opId, kind: 'rows', ...writes(port.getSnapshot()) };
    void store(opId, change, message).then((done) => done && setCards(null));
  };

  /** "Done shopping": what is ticked becomes stock and leaves the list. */
  const finish = async (asked?: string) => {
    // As stored, not as drawn: the other phone may just have finished.
    const done = port.getSnapshot().list.filter((r) => r.checked && !r.finished);
    const chainOf = (row: ListItem) =>
      row.chain ?? planInfo.get(row.weekPlanId ?? '')?.chains[0] ?? settings.usualChain ?? asked ?? null;
    if (done.length === 0) return;
    if (!asked && snapshot.shops.some((s) => s.isOn) && done.some((r) => chainOf(r) === null)) {
      // In a sheet the bar would move into it, and back.
      hideBar();
      setAsking(true);
      return;
    }
    setAsking(false);
    for (const row of done) touched(row.id);
    const change: Change = {
      opId: newId(),
      kind: 'finishShopping',
      items: done.map((r) => ({ id: r.id, chain: chainOf(r) })),
      on: today,
      actions: boughtActions(done, ingredients, today),
    };
    if (await store('finish', change, tn('ui.list.doneBar', done.length))) setFinished((n) => n + 1);
  };

  const row = (item: ListItem) => (
    <ListRow
      key={item.id}
      item={item}
      ingredient={ingredientOf(item)}
      freeze={freeze.has(item.id)}
      check={item.source === 'plan' && cards.check.includes(`${item.weekPlanId}|${item.ingredientId}`)}
      inTrolley={away.has(item.id)}
      onTick={(checked) => tick(item, checked ? item.packs : null)}
      onMore={() => {
        // The bar of the step before would take the room of the sheet.
        hideBar();
        setMore(item.id);
      }}
      onTake={item.list === 'stockUp' && item.source === 'plan' ? () => takeAlong(item) : undefined}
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
  // What "⋯" offers where a lactose-free version is concerned: the food of the row, and the ordinary one.
  const openedFood = opened?.source === 'plan' ? ingredientOf(opened) : undefined;
  const ordinaryFood =
    openedFood?.lactose === 'free' ? ingredients.get(openedFood.versionOf ?? '') : undefined;
  const named = (food: Ingredient) => food.name[getLang() === 'de' ? 'de' : 'en'];
  const openedPlan = opened && plans.find((p) => p.id === opened.weekPlanId);
  const meals =
    openedPlan && opened.ingredientId
      ? mealsFor(openedPlan, opened.ingredientId, recipes, ingredients, today)
      : [];

  const toggleTrolley = () => {
    // What was unticked there is open again: closed, it is back in its place.
    if (trolleyOpen) {
      const back = new Set(live.filter((r) => !r.checked && putBack.has(r.id)).map((r) => r.id));
      setAway((ids) => new Set([...ids].filter((id) => !back.has(id))));
    }
    setTrolleyOpen(!trolleyOpen);
  };

  const inOrder = sections.flatMap((s) => s.aisles.flatMap((a) => a.rows));
  const bar = useBar();
  const onPage = JSON.stringify([
    inOrder.map((r) => r.id),
    inCart.length > 0 && trolleyOpen ? inCart.map((r) => r.id) : inCart.length > 0,
  ]);
  useTapGuard(
    JSON.stringify([
      [adding, more, asking, trolleyOpen, current, empty, changes > 0, stockUps.length > 0],
      onPage,
    ]),
    bar,
  );
  const spare = useKeepPlace(bar, onPage, `${useStatusLine('list')}`);

  return (
    <Screen
      title={t('ui.list')}
      actions={
        <>
          <SyncStatus from="list" />
          <div role="status">
            {changes > 0 && <Button onClick={showAll}>{tn('ui.list.waiting', changes)}</Button>}
          </div>
          <div ref={buttons} className={styles.actions}>
            <Button
              onClick={() => {
                hideBar();
                setAdding(true);
              }}
            >
              {t('ui.list.add')}
            </Button>
            {/* There from the start: a button that appears would move the rows. */}
            {!empty && (
              <Button variant="main" disabled={ticked.length === 0} onClick={() => void finish()}>
                {/* As wide with none ticked as with many: a button that grows moves the list. */}
                <span className={styles.done}>
                  <span aria-hidden="true">{t('ui.list.done', { n: 88 })}</span>
                  <span>
                    {ticked.length ? t('ui.list.done', { n: ticked.length }) : t('ui.list.doneNone')}
                  </span>
                </span>
              </Button>
            )}
          </div>
        </>
      }
    >
      {cards.affected.length > 0 && (
        <Card title={t('ui.foods.affected')}>
          <AffectedDishes affected={cards.affected} />
        </Card>
      )}
      <UnknownDishes meals={cards.unknown} />
      <FixCards gaps={cards.gaps} onStart={showAll} onDone={() => setCards(null)} />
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
        open.length === 0 &&
        (inUse.some((p) => p.weekStart >= thisWeek) ? (
          <StateView text={t('ui.list.empty')} />
        ) : (
          <StateView
            text={t('ui.list.noPlan')}
            action={<LinkButton to="/week">{t('ui.list.plan')}</LinkButton>}
          />
        ))}
      <div className={styles.group}>
        {(!empty || open.length > 0) && here.length === 0 && current === 'week' && (
          <p className={styles.note}>
            {open.length
              ? tn('ui.list.open', open.length)
              : t(trolley.length ? 'ui.list.allTaken' : 'ui.list.empty')}
          </p>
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
              <Button aria-expanded={trolleyOpen} onClick={toggleTrolley}>
                {t('ui.list.trolley', { n: inCart.filter((r) => r.checked).length })}
                <span aria-hidden="true">{trolleyOpen ? '▴' : '▾'}</span>
              </Button>
            </h2>
            {trolleyOpen && <Rows label={t('ui.list.inTrolley')}>{inCart.map(row)}</Rows>}
          </section>
        )}
        <div ref={spare} className={styles.spare} />
      </div>

      <AddSheet
        open={adding}
        onClose={() => setAdding(false)}
        onAdd={(text) => save([manual({ text })], [], t('ui.list.added', { name: text }))}
      />
      {opened && (
        <RowSheet
          key={opened.id}
          item={opened}
          ingredient={ingredientOf(opened)}
          meals={meals}
          recipes={recipes}
          onTake={
            ordinaryFood && potsWith(snapshot, openedFood!.id, today).length > 0
              ? () =>
                  changePots(
                    opened,
                    (s) => takeOrdinary(s, opened, today),
                    t('ui.list.tookOrdinary', { food: named(ordinaryFood) }),
                  )
              : undefined
          }
          onGotFree={
            openedFood && tookOrdinary(snapshot, openedFood.id, today).length > 0
              ? () =>
                  changePots(
                    opened,
                    (s) => ({ puts: gotLactoseFree(s, openedFood.id, today) }),
                    t('ui.foods.gotFreeDone', { food: named(openedFood) }),
                  )
              : undefined
          }
          onClose={() => setMore(null)}
          onTaken={(packs) => {
            setMore(null);
            // What is left of it is a row of its own, and may show.
            keep(restOf(opened));
            const name = plainName(opened, ingredientOf(opened));
            const changed = amounts(packs) !== amounts(packsOf(opened));
            tick(opened, packs, changed ? t('ui.list.amountChanged', { name }) : undefined);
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
