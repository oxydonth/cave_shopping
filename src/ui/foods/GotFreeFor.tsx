// Before "Got the lactose-free one after all" is tapped: every dish it is for, since one pack from
// the shop is for several.
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { dishTitle } from '../model/names.ts';
import { daysOf, sentenceDay, tookOrdinary } from '../model/ordinary.ts';
import { useSnapshot, useToday } from '../port.ts';

export function GotFreeFor({ food }: { food: Id }) {
  const s = useSnapshot((snapshot) => snapshot);
  const today = useToday();
  const dishes = tookOrdinary(s, food, today).map((pot) =>
    t('ui.foods.dishOn', {
      dish: dishTitle(pot.recipe),
      day: daysOf(pot, today)
        .map((date) => sentenceDay(date, today))
        .join(', '),
    }),
  );
  return dishes.length > 0 && <p>{t('ui.foods.gotFreeFor', { dishes: dishes.join('; ') })}</p>;
}
