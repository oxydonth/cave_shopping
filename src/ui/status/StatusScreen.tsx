// "How things stand": every state that holds, each with its way out, and what the server
// reports. Reached from the line on the week and the list, and under "More".
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import type { DateStr, Slot } from '../../domain/types.ts';
import { t } from '../../i18n/index.ts';
import { Card, LinkButton, Screen } from '../base/index.ts';
import { currentPlans } from '../model/deriveList.ts';
import { addDays } from '../model/logic.ts';
import { gapsOf } from '../model/fixWeek.ts';
import { unknownMeals } from '../model/unknown.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { FixCards, problemText } from '../week/index.ts';
import { StateCard } from './cards.tsx';
import { useHeldSync } from './held.ts';
import { LastSync } from './LastSync.tsx';
import { Notices } from './Notices.tsx';
import { useRead } from './read.ts';
import { statesOf, type StateId } from './states.ts';
import styles from './status.module.css';
import { UnknownDishes } from './UnknownDishes.tsx';

const BACK: Record<string, string> = { week: '/week', list: '/list', stock: '/stock', settings: '/settings' };

/** A state that ends while the page is open leaves its room, so that no button moves. */
function Place({ ended, children }: { ended: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const height = useRef(0);
  useLayoutEffect(() => {
    const el = ref.current!;
    el.style.minBlockSize = ended ? `${height.current}px` : '';
    if (!ended) height.current = el.offsetHeight;
  });
  return (
    <div ref={ref} className={styles.stack}>
      {ended ? (
        <Card>
          <p role="status">{t('ui.status.settled')}</p>
        </Card>
      ) : (
        children
      )}
    </div>
  );
}

export function StatusScreen() {
  const today = useToday();
  const from = new URLSearchParams(useLocation().search).get('from') ?? '';
  const read = useRead(usePort());
  const s = useSnapshot((snapshot) => snapshot);
  const now = statesOf({ ...s, sync: useHeldSync() }, read);
  // What comes while the page is open goes below what stands there.
  const [shown, setShown] = useState<StateId[]>(now);
  const fresh = now.filter((id) => !shown.includes(id));
  if (fresh.length > 0) setShown([...shown, ...fresh]);
  const unknown = unknownMeals(s, s.plans, today);
  const gaps = currentPlans(s).flatMap((plan) => gapsOf(s, plan, today));
  const isGap = (date?: DateStr, slot?: Slot) => gaps.some((g) => g.date === date && g.slot === slot);
  // A plan can break without a word, as when both phones changed it.
  const broken = new Set(
    currentPlans(s).flatMap((plan) =>
      (s.problems[plan.id] ?? [])
        .filter((p) => (p.date ?? addDays(plan.weekStart, 6)) >= today && !isGap(p.date, p.slot))
        .map((p) => problemText(p, s)),
    ),
  );
  const calm =
    gaps.length === 0 &&
    broken.size === 0 &&
    shown.length === 0 &&
    unknown.length === 0 &&
    s.sync.notices.length === 0;
  return (
    <Screen title={t('ui.status')} back={BACK[from] ?? '/more'}>
      <div className={styles.stack}>
        {calm && <p>{t('ui.status.fine')}</p>}
        <LastSync />
        {shown.map((id) => (
          <Place key={id} ended={!now.includes(id)}>
            <StateCard id={id} />
          </Place>
        ))}
        <UnknownDishes meals={unknown} swap />
        <FixCards gaps={gaps} />
        {broken.size > 0 && (
          <Card title={t('ui.status.broken')}>
            {[...broken].map((text) => (
              <p key={text}>{text}</p>
            ))}
            <LinkButton to="/week">{t('ui.status.toWeek')}</LinkButton>
          </Card>
        )}
        <Notices />
      </div>
    </Screen>
  );
}
