// Put together from one file per folder; add texts there, not here.
import common from './common-messages.ts';
import eatingOut from './eating-out/messages.ts';
import foods from './foods/messages.ts';
import list from './list/messages.ts';
import recipe from './recipe/messages.ts';
import settings from './settings/messages.ts';
import start from './start/messages.ts';
import status from './status/messages.ts';
import week from './week/messages.ts';
import weigh from './weigh/messages.ts';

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
};
