// A `Problem` as a sentence, also for steps 2e and 2f (WP-6, section 4). With the
// snapshot it names the person and the dish or food; without it only the day.
import type { Problem } from '../../domain/types.ts';
import { formatDate, formatKcal, formatMinutes, formatNumber } from '../../i18n/format.ts';
import { getLang } from '../../i18n/lang.ts';
import { t } from '../../i18n/index.ts';
import { addDays, shopOpen } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import type { Snapshot } from '../port.ts';
import { inSentence } from './names.ts';

/** Sentences of their own, in `common-messages.ts`. */
const OWN = ['wrongSlot', 'retired', 'needlessWithout'] as const;

export type ProblemNames = Pick<Snapshot, 'recipes' | 'ingredients' | 'profiles' | 'settings'>;

export function problemText(problem: Problem, names?: ProblemNames): string {
  const { code, date, slot, actual, limit } = problem;
  const own = OWN.find((o) => o === code);
  if (own) return t(`ui.problem.${own}`);
  const day = date ? formatDate(date, 'weekday') : '';
  const meal = slot ? inSentence(t(`ui.week.${slot}`)) : '';
  const name = problem.personId && names ? personName(names.profiles, problem.personId) : '';
  const recipe = names?.recipes.get(problem.recipeId ?? '');
  const food = names?.ingredients.get(problem.ingredientId ?? '');

  if (code === 'missingMeal' && day && meal) return t('ui.week.open', { day, slot: meal });
  if (code === 'buyOnDay' && date && food && names) {
    // Never a day on which the shops are closed.
    let buy = date;
    while (!shopOpen(buy, names.settings.holidayRegion)) buy = addDays(buy, -1);
    return t('ui.week.buyOnDay', {
      food: food.name[getLang() === 'de' ? 'de' : 'en'],
      day,
      buyDay: formatDate(buy, 'weekday'),
    });
  }
  if (code === 'overTime' && day && recipe && actual !== undefined && limit !== undefined) {
    return t('ui.week.overTime', {
      day,
      dish: dishTitle(recipe),
      time: formatMinutes(actual),
      limit: formatMinutes(limit),
    });
  }
  if ((code === 'dayOver' || code === 'dayUnder') && name && day && actual !== undefined) {
    return t(`ui.week.${code}`, { name, day, kcal: formatKcal(actual) });
  }
  if ((code === 'weekOver' || code === 'weekUnder') && name) return t(`ui.week.${code}`, { name });
  if (code === 'proteinLow' && name && day && actual !== undefined && limit !== undefined) {
    return t('ui.week.proteinLow', {
      name,
      day,
      protein: formatNumber(Math.round(actual)),
      limit: formatNumber(Math.round(limit)),
    });
  }
  if ((code === 'tooFewDishes' || code === 'noRecipeForSlot') && meal) {
    return t('ui.week.fewDishes', { slot: meal });
  }
  if (code === 'cookDaysOver' && actual !== undefined && limit !== undefined) {
    return t('ui.week.cookDaysOver', { actual, limit });
  }
  if (code === 'repeated' && recipe) return t('ui.week.repeated', { dish: dishTitle(recipe) });
  if ((code === 'portionSmall' || code === 'portionLarge') && name && day) {
    return t(`ui.week.${code}`, { name, day });
  }
  if (code === 'freezerFull') return t('ui.week.freezerTooSmall');
  return day ? t('ui.week.problemOn', { day }) : t('ui.week.problem');
}
