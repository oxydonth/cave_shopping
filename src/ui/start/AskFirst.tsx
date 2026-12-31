// No week is planned before both people have a target and have answered the question
// about allergies, however somebody got to the week page.
import { t } from '../../i18n/index.ts';
import { LinkButton, Sheet } from '../base/index.ts';
import { START_PATH } from '../paths.ts';
import { useSnapshot, type Snapshot } from '../port.ts';
import { missing, stepPath } from './steps.ts';

/** Where the first open question is; `null` if a week can be planned. */
export function openQuestion(s: Snapshot): string | null {
  if (s.people.length === 0) return START_PATH;
  const [first] = missing(s);
  return first ? stepPath(first) : null;
}

/** The question about allergies is open for somebody: the first start asks all that is missing. */
export const rulesOpen = (s: Snapshot): boolean => missing(s).some((at) => at.step === 'rules');

/** In place of "Build". */
export function AnswerFirst() {
  const to = useSnapshot(openQuestion) ?? START_PATH;
  return (
    <LinkButton variant="main" to={to}>
      {t('ui.start.answer')}
    </LinkButton>
  );
}

/** In place of the sheet that builds a week. */
export function AnswerFirstSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet open title={t('ui.start.notReady')} onClose={onClose} footer={<AnswerFirst />}>
      <p>{t('ui.start.notReadyText')}</p>
    </Sheet>
  );
}
