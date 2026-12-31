// German for the slot `ui`, one file per folder beside its `messages.ts`: add texts
// there. A key that is missing shows in English (WP14 completes it).
import common from '../../ui/common-messages.de.ts';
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
  ...common,
  ...start,
  ...settings,
  ...week,
  ...recipe,
  ...weigh,
  ...list,
  ...status,
  ...eatingOut,
  ...foods,
} as const;
