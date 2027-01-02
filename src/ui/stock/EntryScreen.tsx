// "What is at home?" (WP-11, "First entry"): search in German or English, say how much and
// where, and the next one follows. Each thing is saved at once. Raw meat and fish only with
// the date on the pack, or, out of the freezer, with how long they have been in it.
import { useRef, useState } from 'react';
import { useBlocker, useLocation, useNavigate, useParams } from 'react-router';
import { aliases } from '../../data/ingredients/aliases.ts';
import type { DateStr, Id, Ingredient, StockAction } from '../../domain/types.ts';
import { formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { isLoose } from '../../logic/packs.ts';
import { defaultPlace, isFrozenGoods } from '../../logic/place.ts';
import {
  Button,
  Card,
  Field,
  NumberField,
  Row,
  Rows,
  Screen,
  Segments,
  SelectField,
  Sheet,
} from '../base/index.ts';
import { searchItems } from '../model/inventory.ts';
import { addDays } from '../model/logic.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { foodName } from '../week/names.ts';
import { DateForm, dateWords } from './DateForm.tsx';
import {
  amountText,
  byPiece,
  dateText,
  firstToEnd,
  mustBeCold,
  PLACES,
  stockRows,
  type Place,
} from './rows.ts';
import styles from './stock.module.css';
import { useStore } from './store.ts';

/** More results than this and one types another letter. */
const MOST = 8;
/** More packs than this in one step is a typing mistake. */
const MOST_PACKS = 30;

type Unit = 'packs' | 'pieces' | 'grams';

/** Names that begin with what was typed come first. */
function found(query: string, ingredients: ReadonlyMap<Id, Ingredient>): Id[] {
  const word = query.trim().toLowerCase();
  if (!word) return [];
  const rank = (id: Id) => {
    const { name } = ingredients.get(id)!;
    const both = [name.de.toLowerCase(), name.en.toLowerCase()];
    if (both.includes(word)) return 0;
    return both.some((one) => one.startsWith(word)) ? 1 : 2;
  };
  return searchItems(word, ingredients, aliases, [])
    .map((hit) => hit.ingredientId!)
    .sort((a, b) => rank(a) - rank(b))
    .slice(0, MOST);
}

export function EntryScreen() {
  const navigate = useNavigate();
  const fromStart = (useLocation().state as { from?: string } | null)?.from === 'start';
  const atFreezer = useParams()['place'] === 'freezer';
  const s = useSnapshot((snapshot) => snapshot);
  const today = useToday();
  const [query, setQuery] = useState('');
  const [chosen, setChosen] = useState<Id | null>(null);
  /** The lots entered on this visit: what is undone leaves the list again. */
  const [entered, setEntered] = useState<Id[]>([]);
  const search = useRef<HTMLDivElement>(null);
  const back = fromStart ? '/start' : '/stock';
  const ingredient = chosen === null ? undefined : s.ingredients.get(chosen);
  const rows = stockRows(s).filter((row) => entered.includes(row.lot.id));

  return (
    <Screen
      title={t(fromStart ? 'stock.enter.first' : 'stock.enter')}
      back={back}
      actions={
        <Button variant="main" onClick={() => void navigate(back)}>
          {t('stock.enter.done')}
        </Button>
      }
    >
      <p className={styles.note}>{t('stock.enter.hint')}</p>
      <div ref={search}>
        <Field
          type="search"
          label={t('stock.enter.search')}
          value={query}
          autoComplete="off"
          onChange={(value) => {
            setQuery(value);
            setChosen(null);
          }}
        />
      </div>
      {ingredient ? (
        <Amount
          key={ingredient.id}
          ingredient={ingredient}
          atFreezer={atFreezer}
          onAdded={(ids) => {
            setEntered((was) => [...was, ...ids]);
            setChosen(null);
            setQuery('');
            search.current?.querySelector('input')?.focus();
          }}
        />
      ) : (
        query.trim() !== '' &&
        (found(query, s.ingredients).length ? (
          <Rows label={t('stock.enter.results')}>
            {found(query, s.ingredients).map((id) => (
              <Row key={id} title={foodName(s.ingredients, id)} onClick={() => setChosen(id)} />
            ))}
          </Rows>
        ) : (
          <p>{t('stock.enter.none')}</p>
        ))
      )}
      {rows.length > 0 && (
        <section className={styles.section}>
          <h2>{t('stock.enter.added')}</h2>
          <Rows>
            {rows.map((row) => (
              <Row
                key={row.lot.id}
                title={foodName(s.ingredients, row.ingredient.id)}
                value={amountText(row.ingredient, row.item.grams)}
                detail={`${t(`stock.place.${row.item.place}`)} · ${dateText(row, today)}`}
              />
            ))}
          </Rows>
        </section>
      )}
      {ingredient && <AskBeforeLeaving food={foodName(s.ingredients, ingredient.id)} />}
    </Screen>
  );
}

/**
 * A food chosen and not added: "Done", "Back" and the tabs ask before it is forgotten. Only
 * there while one is chosen.
 */
function AskBeforeLeaving({ food }: { food: string }) {
  const leaving = useBlocker(
    ({ currentLocation, nextLocation }) => currentLocation.pathname !== nextLocation.pathname,
  );
  return (
    <Sheet
      open={leaving.state === 'blocked'}
      title={t('stock.enter.unsaved')}
      onClose={() => leaving.reset?.()}
    >
      <div className={styles.block}>
        <p>{t('stock.enter.unsavedText', { food })}</p>
        <Button onClick={() => leaving.proceed?.()}>{t('stock.enter.leave')}</Button>
      </div>
    </Sheet>
  );
}

/** How much of it, where, and until when. */
function Amount({
  ingredient,
  atFreezer,
  onAdded,
}: {
  ingredient: Ingredient;
  atFreezer: boolean;
  onAdded: (lotIds: Id[]) => void;
}) {
  const port = usePort();
  const today = useToday();
  const ingredients = useSnapshot((s) => s.ingredients);
  const store = useStore();
  // Eggs and loose goods are counted first, a bag of carrots as a bag.
  const first = byPiece(ingredient) && (!!ingredient.pieceStep || isLoose(ingredient));
  const units: Unit[] = [
    ...(first ? (['pieces'] as const) : []),
    ...(!isLoose(ingredient) ? (['packs'] as const) : []),
    ...(!first && byPiece(ingredient) ? (['pieces'] as const) : []),
    'grams',
  ];
  const [unit, setUnit] = useState<Unit>(units[0]!);
  const [pack, setPack] = useState(ingredient.packs[0]?.grams ?? 0);
  const [count, setCount] = useState<number | null>(units[0] === 'grams' ? null : 1);
  const [opened, setOpened] = useState(false);
  const [chosenPlace, setPlace] = useState<Place | null>(null);
  const [dating, setDating] = useState(false);
  // What has to be kept cold is not offered the cupboard.
  const places = PLACES.filter((value) => value !== 'cupboard' || !mustBeCold(ingredient, opened));
  const wanted = chosenPlace ?? (atFreezer ? 'freezer' : defaultPlace(ingredient, opened));
  const place = places.includes(wanted) ? wanted : 'fridge';

  const valid = count !== null && count > 0 && (unit !== 'packs' || (count % 1 === 0 && count <= MOST_PACKS));
  // Frozen goods outside the freezer have thawed: their date on the pack no longer holds.
  const thaws = isFrozenGoods(ingredient) && place !== 'freezer';
  const raw = !!ingredient.rawAnimal && !thaws;
  // Frozen at home, the date on the pack says nothing any more.
  const longFrozen = place === 'freezer' && !isFrozenGoods(ingredient);

  const add = async (useBy?: DateStr) => {
    if (!valid) return;
    const grams = unit === 'packs' ? pack : unit === 'pieces' ? count * ingredient.gramsPerPiece! : count;
    const one: StockAction = {
      do: 'enter',
      ingredientId: ingredient.id,
      grams,
      packGrams: grams,
      rough: false,
      opened: opened && !isLoose(ingredient),
      place,
      origin: 'entry',
      ...(useBy && { useBy }),
    };
    // Several packs are several, each with its own date and state; one of them is the opened one.
    const actions =
      unit === 'packs'
        ? Array.from({ length: count }, (_, n): StockAction => (n ? { ...one, opened: false } : one))
        : [one];
    let before = new Set<Id>();
    const food = foodName(ingredients, ingredient.id);
    const done = await store(
      (s) => {
        before = new Set(s.lots.map((lot) => lot.id));
        return actions;
      },
      // The date that counts, as the row says it, with its month as a word: an opened pack keeps
      // less than its date, and a mistyped one shows.
      (after) => {
        const first = firstToEnd(after, (id) => !before.has(id));
        return first
          ? t('stock.enter.addedDateBar', { food, date: dateText(first, today, dateWords) })
          : t('stock.enter.addedBar', { food });
      },
    );
    if (done) onAdded(port.getSnapshot().lots.flatMap((lot) => (before.has(lot.id) ? [] : [lot.id])));
  };

  return (
    <Card title={foodName(ingredients, ingredient.id)}>
      <div className={styles.block}>
        {/* Not around the date forms below: each of those is a form of its own. */}
        <form
          className={styles.block}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            if (!raw) void add();
          }}
        >
          {units.length > 1 && (
            <Segments
              label={t('stock.enter.unit')}
              hideLabel
              options={units.map((value) => ({ value, label: t(`stock.unit.${value}`) }))}
              value={unit}
              onChange={(value) => {
                setUnit(value);
                setCount(value === 'grams' ? null : 1);
              }}
            />
          )}
          {unit === 'packs' && ingredient.packs.length > 1 && (
            <SelectField
              label={t('stock.enter.packSize')}
              value={String(pack)}
              onChange={(value) => setPack(Number(value))}
              options={ingredient.packs.map(({ grams }) => ({
                value: String(grams),
                label: formatWeight(grams),
              }))}
            />
          )}
          <NumberField
            key={unit}
            label={
              unit === 'packs' && ingredient.packs.length === 1
                ? t('stock.enter.packsOf', { size: formatWeight(pack) })
                : t(`stock.enter.how.${unit}`)
            }
            kind={unit === 'packs' ? 'integer' : 'decimal'}
            value={count}
            onChange={setCount}
          />
          {!isLoose(ingredient) && (
            <label className={styles.tick}>
              <input type="checkbox" checked={opened} onChange={(e) => setOpened(e.target.checked)} />
              {t('stock.enter.opened')}
            </label>
          )}
          <Segments
            label={t('stock.enter.where')}
            options={places.map((value) => ({ value, label: t(`stock.place.${value}`) }))}
            value={place}
            onChange={setPlace}
          />
          {thaws && <p className={styles.note}>{t('stock.enter.thawed')}</p>}
          {!raw && (
            <Button variant="main" type="submit" disabled={!valid}>
              {t('stock.enter.add')}
            </Button>
          )}
        </form>
        {/* The kinder end of a rough answer: frozen food past its time has lost taste, no more. */}
        {raw && longFrozen ? (
          <>
            <p>{t('stock.enter.frozenWhen')}</p>
            <div className={styles.buttons}>
              {(
                [
                  ['stock.enter.thisMonth', 0],
                  ['stock.enter.longer', 30],
                ] as const
              ).map(([label, days]) => (
                <Button
                  key={label}
                  disabled={!valid}
                  onClick={() => void add(addDays(today, (ingredient.keepsDays.frozen ?? 90) - days))}
                >
                  {t(label)}
                </Button>
              ))}
            </div>
          </>
        ) : raw ? (
          <>
            <p>{t('stock.enter.dateNeeded')}</p>
            <div className={styles.buttons}>
              {([0, 1, 2] as const).map((days) => (
                <Button key={days} disabled={!valid} onClick={() => void add(addDays(today, days))}>
                  {t(`stock.enter.in.${days}`)}
                </Button>
              ))}
            </div>
            <div className={styles.line}>
              <DateForm
                ingredient={ingredient}
                boughtOn={today}
                entered
                save={t('stock.enter.addDate')}
                onSave={(date) => void add(date)}
              />
            </div>
          </>
        ) : (
          !longFrozen &&
          !thaws && (
            <>
              <Button variant="quiet" aria-expanded={dating} onClick={() => setDating(!dating)}>
                {t('stock.enter.withDate')}
              </Button>
              {dating && (
                <div className={styles.line}>
                  <DateForm
                    ingredient={ingredient}
                    boughtOn={today}
                    entered
                    save={t('stock.enter.addDate')}
                    onSave={(date) => void add(date)}
                  />
                </div>
              )}
            </>
          )
        )}
      </div>
    </Card>
  );
}
