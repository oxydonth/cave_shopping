// What is at home, as the Stock page shows it: one row for each pack, what has to be used
// first on top. Only what the app knows is said, and never that something is safe.
import type { DateStr, Ingredient, Lot, StockItem } from '../../domain/types.ts';
import { formatDate, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { isLoose } from '../../logic/packs.ts';
import { defaultPlace, isFrozenGoods } from '../../logic/place.ts';
import { lotDates, type LotDates } from '../model/inventory.ts';
import { addDays, diffDays } from '../model/logic.ts';
import type { Snapshot } from '../port.ts';
import { foodName } from '../week/names.ts';

/** Within this many days a thing stands on top. */
const SOON_DAYS = 3;

export type Place = StockItem['place'];
export const PLACES: readonly Place[] = ['fridge', 'freezer', 'cupboard'];

/**
 * Meat, fish, dairy and frozen goods, and what goes into the fridge once it is open: as the
 * food data has it. Of vegetables and fruit only the usual place is known, not a need.
 */
export const mustBeCold = (ingredient: Ingredient, opened: boolean): boolean =>
  !!ingredient.rawAnimal ||
  (ingredient.aisle !== 'produce' && defaultPlace(ingredient, opened) !== 'cupboard');

/** Stands in the cupboard and should not. */
export const misplaced = ({ item, ingredient }: StockRow): boolean =>
  item.place === 'cupboard' && (!!item.thawed || mustBeCold(ingredient, item.opened));

export interface StockRow {
  lot: Lot;
  item: StockItem;
  ingredient: Ingredient;
  dates: LotDates;
}

export function stockRows(s: Snapshot): StockRow[] {
  const dates = lotDates(s.lots, s.moves, s.ingredients);
  const lots = new Map(s.lots.map((lot) => [lot.id, lot]));
  return s.stock.flatMap((item) => {
    const lot = lots.get(item.id);
    const ingredient = s.ingredients.get(item.ingredientId);
    return lot && ingredient ? [{ lot, item, ingredient, dates: dates.get(lot.id)! }] : [];
  });
}

/** Of these lots the one that ends first: what a message about several says. */
export const firstToEnd = (s: Snapshot, isOne: (lotId: string) => boolean): StockRow | undefined =>
  stockRows(s)
    .filter((row) => isOne(row.lot.id) && row.item.useBy !== null)
    .sort((a, b) => a.item.useBy!.localeCompare(b.item.useBy!))[0];

export interface Sections {
  soon: StockRow[];
  fridge: StockRow[];
  freezer: StockRow[];
  cupboard: StockRow[];
}

/** By the day it keeps until, then by name; what has no date comes last. On top also what lies wrong. */
export function sections(s: Snapshot, today: DateStr): Sections {
  const until = addDays(today, SOON_DAYS);
  const name = (row: StockRow) => foodName(s.ingredients, row.ingredient.id);
  const sorted = stockRows(s).sort(
    (a, b) =>
      (a.item.useBy ?? '9999').localeCompare(b.item.useBy ?? '9999') ||
      name(a).localeCompare(name(b)) ||
      a.lot.id.localeCompare(b.lot.id),
  );
  const found: Sections = { soon: [], fridge: [], freezer: [], cupboard: [] };
  for (const row of sorted) {
    const soon = misplaced(row) || (row.item.useBy !== null && row.item.useBy <= until);
    found[soon ? 'soon' : row.item.place].push(row);
  }
  return found;
}

/** Whether somebody counts this food in pieces: also what is sold loose besides its bags. */
export const byPiece = (ingredient: Ingredient): boolean =>
  !!ingredient.gramsPerPiece &&
  (!!ingredient.pieceStep || isLoose(ingredient) || ingredient.packs.some((p) => p.label === 'lose'));

/** Half pieces are told; less than one half is said by weight. */
export function amountText(ingredient: Ingredient, grams: number): string {
  if (byPiece(ingredient)) {
    const pieces = Math.round((2 * grams) / ingredient.gramsPerPiece!) / 2;
    if (pieces >= 0.5) return tn('stock.pieces', pieces);
  }
  return formatWeight(Math.round(grams));
}

/** A weekday says which day only within a week. */
export function dayName(date: DateStr, today: DateStr): string {
  const days = diffDays(today, date);
  if (days === 0) return t('stock.day.today');
  if (days === 1) return t('stock.day.tomorrow');
  if (days === -1) return t('stock.day.yesterday');
  if (Math.abs(days) < 7) return formatDate(date, 'weekday');
  return formatDate(date, Math.abs(days) < 300 ? 'day' : 'long');
}

/** Raw meat and fish and what was thawed: past its date there is no "check it". */
export const isPast = ({ item }: StockRow, today: DateStr): boolean =>
  item.useBy !== null && item.useBy < today;
export const isOver = (row: StockRow, today: DateStr): boolean =>
  isPast(row, today) &&
  (!!row.ingredient.rawAnimal || !!row.item.thawed) &&
  !onlyTaste(row.item, row.dates.by, row.ingredient);

/**
 * Past its time in the freezer a food loses taste, which is no danger: what was frozen in time,
 * or came frozen. What was frozen after its date keeps that date, and is not meant here.
 */
export const onlyTaste = (item: StockItem, by: LotDates['by'], ingredient: Ingredient): boolean =>
  item.place === 'freezer' && !item.thawed && (by === 'freezer' || isFrozenGoods(ingredient));

/**
 * Until when it keeps, as far as the app knows: a date from the pack or an estimate of ours. Rows
 * and messages both say it with this; `say` writes the day.
 */
export function dateText(
  row: StockRow,
  today: DateStr,
  say: (date: DateStr, today: DateStr) => string = dayName,
): string {
  const { item, dates, ingredient } = row;
  if (item.useBy === null) return t(ingredient.rawAnimal ? 'stock.row.needed' : 'stock.row.noDate');
  const day = say(item.useBy, today);
  const onPack = dates.by === 'pack';
  if (isPast(row, today)) {
    const passed = t(onPack ? 'stock.row.passedPack' : 'stock.row.passedEstimate', { day });
    if (onlyTaste(item, dates.by, ingredient)) return t('stock.row.taste', { passed });
    return isOver(row, today) ? t('stock.row.throw', { passed }) : t('stock.row.check', { passed });
  }
  if (onPack) return t('stock.row.pack', { day });
  return t(dates.by === 'guess' ? 'stock.row.guess' : 'stock.row.estimate', { day });
}

/** "Opened" and "thawed", where it lies when the row stands among others, and if it lies wrong. */
export function stateText(row: StockRow, withPlace: boolean): string {
  const said = [
    ...(row.item.thawed ? [t('stock.row.thawed')] : row.item.opened ? [t('stock.row.opened')] : []),
    ...(withPlace ? [t(`stock.place.${row.item.place}`)] : []),
    ...(misplaced(row) ? [t('stock.row.cold')] : []),
  ];
  return said.join(' · ');
}
