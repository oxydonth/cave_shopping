// The parts of an amount in words.
import { formatPack, formatVolume, formatWeight } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import type { Ingredient, ListItem } from '../../domain/types.ts';
import { amountOf, neededOf, type Part, type Size, type Unit } from '../model/shopping.ts';

const count = (unit: Unit, n: number) => tn(`ui.list.unit.${unit}`, n);

function measured(size: Size): string {
  const text = size.ml ? formatVolume(size.ml, { l: true }) : formatWeight(size.grams, { kg: true });
  return size.drained ? t('ui.list.drained', { size: text }) : text;
}

export function partText(part: Part): string {
  if (part.kind === 'weight') return formatWeight(part.grams, { kg: true });
  if (part.kind === 'pieces') {
    // What the packs do not hold is bought one by one.
    const loose = part.count - part.boxes.reduce((sum, box) => sum + box, 0);
    const each = [...part.boxes, ...(loose > 0 ? [t('ui.list.looseCount', { count: loose })] : [])];
    const boxes = part.boxes.length ? ` (${each.join(' + ')})` : '';
    return `${count(part.unit, part.count)}${boxes}`;
  }
  const { size } = part;
  if (!size.container) return formatPack(part.count, size.grams);
  const container = size.weighed ? 'weighedBunch' : size.container;
  return tn(`ui.list.pack.${container}`, part.count, { size: measured(size) });
}

/** What to take: "10 eggs", "2 tins, 240 g drained each". */
export function amountText(ingredient: Ingredient | undefined, packs: ListItem['packs']): string {
  return amountOf(ingredient, packs).map(partText).join(' + ');
}

export const neededText = (
  ingredient: Ingredient,
  grams: number,
  key: 'ui.list.needs' | 'ui.list.weekNeeds' = 'ui.list.needs',
): string => t(key, { amount: partText(neededOf(ingredient, grams)) });
