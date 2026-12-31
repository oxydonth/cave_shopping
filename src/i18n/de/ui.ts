// German for the slot `ui`, one file per folder beside its `messages.ts`: add texts
// there. A key that is missing shows in English (WP14 completes it).
import start from '../../ui/start/messages.de.ts';
import settings from '../../ui/settings/messages.de.ts';
import week from '../../ui/week/messages.de.ts';
import recipe from '../../ui/recipe/messages.de.ts';
import weigh from '../../ui/weigh/messages.de.ts';
import list from '../../ui/list/messages.de.ts';
import status from '../../ui/status/messages.de.ts';
import eatingOut from '../../ui/eating-out/messages.de.ts';
import foods from '../../ui/foods/messages.de.ts';

export default {
  ...start,
  ...settings,
  ...week,
  ...recipe,
  ...weigh,
  ...list,
  ...status,
  ...eatingOut,
  ...foods,
  'ui.problem.wrongSlot': 'Ein Gericht steht bei einer Mahlzeit, für die es nicht gedacht ist.',
  'ui.problem.retired': 'Ein Gericht dieser Woche wird nicht mehr eingeplant.',
  'ui.problem.needlessWithout': 'Jemand lässt etwas weg, das diese Person essen mag.',
} as const;
