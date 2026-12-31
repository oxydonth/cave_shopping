// Step 2b owns this: a `Problem` as a sentence, also for steps 2e and 2f. WP-6,
// section 4, has one sentence per code; the stand-in knows only the day.
import type { Problem } from '../../domain/types.ts';
import { formatDate } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';

export function problemText(problem: Problem): string {
  return problem.date
    ? t('ui.week.problemOn', { day: formatDate(problem.date, 'weekday') })
    : t('ui.week.problem');
}
