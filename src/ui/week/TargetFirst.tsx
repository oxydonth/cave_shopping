// No week is planned for somebody without a daily target: the page and the sheet name who,
// and lead to where it is set.
import type { Id } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { LinkButton, Sheet } from '../base/index.ts';
import { personName } from '../model/names.ts';
import { targetPath } from '../paths.ts';
import { useSnapshot, type Snapshot } from '../port.ts';

/** The first person without a daily target; `null` if everybody has one. */
export const withoutTarget = (s: Snapshot): Id | null =>
  s.planningPeople.find((person) => !(person.dailyKcal > 0))?.id ?? null;

/** Why there is no week to build. */
export function NoTarget({ person }: { person: Id }) {
  const name = useSnapshot((s) => personName(s.profiles, person));
  return <p>{t('ui.week.noTarget', { name })}</p>;
}

/** In place of "Build". */
export function TargetFirst({ person }: { person: Id }) {
  const name = useSnapshot((s) => personName(s.profiles, person));
  return (
    <LinkButton variant="main" to={targetPath(person)}>
      {t('ui.week.setTarget', { name })}
    </LinkButton>
  );
}

/** In place of the sheet that builds a week. */
export function TargetFirstSheet({ person, onClose }: { person: Id; onClose: () => void }) {
  return (
    <Sheet open title={t('ui.week.buildTitle')} onClose={onClose} footer={<TargetFirst person={person} />}>
      <NoTarget person={person} />
    </Sheet>
  );
}
