import type { Label } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';

/** In the order they are asked. */
export const RULES = [
  'nuts',
  'lactose',
  'gluten',
  'egg',
  'fish',
  'pork',
  'meat',
  'alcohol',
] as const satisfies readonly Label[];

export const labelName = (label: Label): string => t(`ui.foods.label.${label}`);

/** For a line that sums up a person's rules. */
export const ruleNames = (labels: readonly Label[]): string =>
  RULES.filter((label) => labels.includes(label))
    .map(labelName)
    .join(', ');
