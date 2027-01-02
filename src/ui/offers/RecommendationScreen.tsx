// The answer of the comparison (WP-10, "Recommendation"): where to go, about how much, and why.
// Nothing changes before "Use this plan".
import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { todayBerlin } from '../../app/today.ts';
import type { DateStr, Offer, ShopOption, WeekInput, Write } from '../../domain/types.ts';
import { formatDate, formatMoney, formatPercent } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { rowId } from '../../sync/ids.ts';
import { Button, Card, LinkButton, Screen, StateView } from '../base/index.ts';
import { addDays, weekStartOf } from '../model/logic.ts';
import { planAt } from '../model/plans.ts';
import { weekDates } from '../model/weekView.ts';
import { SHOPS_PATH } from '../offer-entry/paths.ts';
import { activeShops } from '../offer-entry/shops.ts';
import { SourceStatus } from '../offer-entry/SourceStatus.tsx';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { BuildSheet, PreviewDays, problemText, save } from '../week/index.ts';
import { begin } from './begin.ts';
import { newest, optimiseInput } from './input.ts';
import { toAccepted } from './lines.ts';
import { useFoodName } from './names.ts';
import styles from './offers.module.css';
import { CheckPack, OfferProduct, useNotThisProduct } from './Product.tsx';
import { openQuestions } from './questions.ts';
import { clearSearch, useSearch, type Search } from './search.ts';
import {
  inputKey,
  offersUsed,
  toRecommendation,
  type RecommendationView,
  type UsedFood,
} from './viewModel.ts';

/** The progress is shown only when the search takes a moment, and a word more when it takes long. */
const SHOW_MS = 500;
const LONG_MS = 5000;

function Running({ shops, progress }: { shops: number; progress: number }) {
  const [waited, setWaited] = useState(0);
  useEffect(() => {
    const timers = [SHOW_MS, LONG_MS].map((ms) => setTimeout(() => setWaited(ms), ms));
    return () => timers.forEach(clearTimeout);
  }, []);
  if (waited < SHOW_MS) return null;
  return (
    <div className={styles.block}>
      <p role="status">{tn('offers.running', shops)}</p>
      <progress value={progress} max={1} aria-label={tn('offers.running', shops)} />
      {waited >= LONG_MS && <p role="status">{t('offers.longer')}</p>}
      <Button onClick={clearSearch}>{t('offers.cancel')}</Button>
    </div>
  );
}

const shortList = (foods: string[]): string =>
  foods.length > 3
    ? t('offers.andMore', { foods: foods.slice(0, 3).join(', '), count: foods.length - 3 })
    : foods.join(', ');

function useNames() {
  const shops = useSnapshot((s) => s.shops);
  const food = useFoodName();
  return {
    food,
    shop: (chain: string) => shops.find((one) => one.chain === chain)?.name ?? chain,
    used: (foods: UsedFood[]) =>
      shortList(
        foods.map(({ ingredientId, ifEnough }) =>
          ifEnough ? t('offers.ifEnough', { food: food(ingredientId) }) : food(ingredientId),
        ),
      ),
  };
}

/** Where to go, about how much, and why: above the button, so that both are seen together. */
function Head({ view }: { view: RecommendationView }) {
  const names = useNames();
  const threshold = useSnapshot((s) => s.settings.secondShopCents);
  const { best } = view;
  if (!best) return null;
  const chain = best.option.chains[0];
  const usesUp = best.usesUp.length > 0 && <p>{t('offers.usesUp', { foods: names.used(best.usesUp) })}</p>;
  if (view.trip === 'no' || !chain)
    return (
      <>
        <h2>{t('offers.nothing')}</h2>
        <p className={styles.note}>{t('offers.nothingText', { amount: formatMoney(threshold) })}</p>
        {usesUp}
      </>
    );
  const isUsual = view.basis === 'usual';
  return (
    <>
      <h2>{t(isUsual ? 'offers.listFor' : 'offers.goTo', { shop: names.shop(chain) })}</h2>
      <p>{t(best.about ? 'offers.tillAbout' : 'offers.till', { amount: formatMoney(best.tillCents) })}</p>
      {view.trip === 'ifConfirmed' && (
        <p role="alert">{t('offers.maybeNothing', { foods: best.confirm.map(names.food).join(', ') })}</p>
      )}
      {isUsual && <p>{t('offers.noOffers')}</p>}
      {view.reasons.length > 0 && (
        <ul>
          {view.reasons.map((reason) => (
            <li key={reason.kind}>
              {reason.kind === 'food'
                ? t('offers.why.food', {
                    amount: formatMoney(reason.cents),
                    shop: names.shop(reason.other),
                  })
                : reason.kind === 'spoil'
                  ? reason.dearerCents
                    ? t('offers.why.spoilDearer', { amount: formatMoney(reason.dearerCents) })
                    : t('offers.why.spoil')
                  : reason.kind === 'taste'
                    ? t('offers.why.taste')
                    : reason.kind === 'guess' || reason.kind === 'overall' || reason.kind === 'late'
                      ? t(`offers.why.${reason.kind}`)
                      : reason.other === null
                        ? t(`offers.why.${reason.kind as 'betterKnown' | 'usual'}Alone`)
                        : t(`offers.why.${reason.kind}`, { shop: names.shop(reason.other) })}
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

function Facts({ view, onPair }: { view: RecommendationView; onPair: (option: ShopOption) => void }) {
  const names = useNames();
  const threshold = useSnapshot((s) => s.settings.secondShopCents);
  const { best, second } = view;
  if (!best || view.trip === 'no') return null;
  const { estimatedPercent } = best;
  return (
    <>
      {best.offerMeals > 0 && <p>{tn('offers.offerMeals', best.offerMeals)}</p>}
      {best.usesUp.length > 0 && <p>{t('offers.usesUp', { foods: names.used(best.usesUp) })}</p>}
      {view.basis === 'offers' && estimatedPercent > 0 && (
        <p>
          {estimatedPercent === 100
            ? t('offers.allEstimated')
            : t('offers.estimated', { percent: formatPercent(estimatedPercent / 100) })}
        </p>
      )}
      {view.others.map((other) => (
        <div key={other.chain}>
          <p>
            {other.kind === 'dearer' || other.kind === 'cheaper'
              ? t(`offers.other.${other.kind}${other.about ? 'About' : ''}`, {
                  shop: names.shop(other.chain),
                  amount: formatMoney(other.cents),
                })
              : t(`offers.other.${other.kind}`, { shop: names.shop(other.chain) })}
          </p>
          {other.usesUp.length > 0 && (
            <p className={styles.note}>{t('offers.usesUp', { foods: names.used(other.usesUp) })}</p>
          )}
        </div>
      ))}
      {second?.kind === 'pair' ? (
        <>
          <p>
            {t('offers.pair', {
              shops: t('offers.and', {
                first: names.shop(second.option.chains[0]!),
                second: names.shop(second.option.chains[1]!),
              }),
              amount: formatMoney(second.savingCents),
            })}
          </p>
          <Button onClick={() => onPair(second.option)}>{t('offers.useBoth')}</Button>
        </>
      ) : (
        second && (
          <p>
            {second.kind === 'none'
              ? t('offers.pairNone', { amount: formatMoney(threshold) })
              : t(second.kind === 'late' ? 'offers.pairLate' : 'offers.pairNeedsAll')}
          </p>
        )
      )}
    </>
  );
}

/** Each offer the week counts on, in the shop's own words beside our food. */
function Offers({ option, onWrong }: { option: ShopOption; onWrong: (offer: Offer) => void }) {
  const names = useNames();
  const offers = useSnapshot((s) => s.offers);
  const used = offersUsed(option, offers);
  if (used.length === 0) return null;
  return (
    <details className={styles.fold}>
      <summary>{t('offers.inPlan', { count: used.length })}</summary>
      {used.map(({ ingredientId, offer }) => (
        <div key={`${ingredientId}|${offer.id}`} className={styles.block}>
          <p>
            <strong className={styles.line}>{names.food(ingredientId)}</strong>
            <OfferProduct offer={offer} />
            <span className={styles.line}>
              {[
                names.shop(offer.chain),
                formatMoney(offer.priceCents),
                offer.condition !== 'none' && t(`offers.row.${offer.condition}`),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
            <CheckPack />
          </p>
          <Button
            aria-label={t('offers.notThisFor', { food: names.food(ingredientId) })}
            onClick={() => onWrong(offer)}
          >
            {t('offers.notThis')}
          </Button>
        </div>
      ))}
    </details>
  );
}

/** The way to the offers that wait for an answer, while there are any. */
function Questions() {
  const today = useToday();
  const count = useSnapshot((s) => openQuestions(s, today).length);
  return count > 0 ? (
    <LinkButton to="/offers/questions">{tn('offers.questionsWait', count)}</LinkButton>
  ) : null;
}

/** What is not known, and what else there is to see. */
function Doubts({ view }: { view: RecommendationView }) {
  const names = useNames();
  return (
    <>
      {view.basis === 'offers' &&
        view.unchecked.map((chain) => (
          <p key={chain}>{t('offers.unchecked', { shop: names.shop(chain) })}</p>
        ))}
      {view.partial.map(({ chain, couldBeCheaper }) => (
        <p key={chain}>
          {t(couldBeCheaper ? 'offers.partialCheaper' : 'offers.partial', { shop: names.shop(chain) })}
        </p>
      ))}
      {view.old.map(({ chain, checkedAt }) => (
        <p key={chain} role="alert">
          {t('offers.old', {
            shop: names.shop(chain),
            day: formatDate(todayBerlin(new Date(checkedAt)), 'day'),
          })}
        </p>
      ))}
      {view.noWeek.length > 0 && view.best && (
        <details className={styles.fold}>
          <summary>{t('offers.whyNot')}</summary>
          {view.noWeek.map((chain) => (
            <p key={chain}>{t('offers.noWeek', { shop: names.shop(chain) })}</p>
          ))}
        </details>
      )}
    </>
  );
}

function Answer({ search }: { search: Extract<Search, { state: 'done' }> }) {
  const port = usePort();
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const navigate = useNavigate();
  const { week, input, result } = search;
  const view = useMemo(() => toRecommendation(result, input, new Date()), [result, input]);
  const key = useMemo(() => inputKey(input), [input]);
  const isStale = () => {
    const data = port.getSnapshot();
    return inputKey(optimiseInput(newest(week, data, today), data, today, new Date())) !== key;
  };
  /** A second tap while the first is being saved does nothing. */
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [asking, setAsking] = useState<ShopOption | null>(null);
  // Looked at again on each change of the data: what was accepted meanwhile must not be replaced.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const changed = useMemo(() => isStale(), [s, key]);
  // The own saving is no news.
  const stale = changed && !saving;
  const again = (seed: number) => begin(port, today, { ...week, seed });
  const plan = planAt(s, week.weekStart > today ? week.weekStart : today);
  const names = useNames();
  const notThis = useNotThisProduct();

  /** The week is then searched again, at the prices that are left. */
  const wrong = async (offer: Offer) => {
    pending.current = true;
    const ok = await notThis(offer);
    pending.current = false;
    if (ok) again(week.seed);
  };

  const accept = async (option: ShopOption) => {
    if (pending.current || isStale()) return;
    // Only replacing the week in use is asked about.
    if (plan && week.weekStart <= today && asking !== option) return setAsking(option);
    const { planId, ...row } = toAccepted(option, input, result.ranked);
    const full = week.freezerGrams === 0 && s.settings.freezerGrams > 0;
    const stored = s.settings.freezerWeek;
    const puts: Write[] = [
      {
        table: 'accepted_weeks',
        id: rowId('accepted_weeks', { planId }),
        // An instant, not a day.
        patch: { planId, ...row, acceptedAt: new Date().toJSON() },
      },
    ];
    if (full !== (stored?.weekStart === week.weekStart && stored.grams === 0))
      puts.push({
        table: 'settings',
        id: rowId('settings', { key: 'freezerWeek' }),
        patch: { key: 'freezerWeek', value: full ? { weekStart: week.weekStart, grams: 0 } : null },
      });
    pending.current = true;
    setSaving(true);
    const change = { kind: 'savePlan', plan: option.plan, chains: option.chains, puts } as const;
    const ok = await save(port, change, t('offers.used'));
    pending.current = false;
    if (!ok) return setSaving(false);
    clearSearch();
    void navigate('/list');
  };

  const { best } = view;
  const days = weekDates(week.weekStart).filter((day) => day >= today);
  return (
    <div key={search.run} data-late className={styles.block}>
      <p className={styles.note}>
        {t('offers.week', {
          day: formatDate(week.weekStart, 'day'),
          trip: formatDate(week.shoppingDay, 'weekday'),
        })}
      </p>
      {stale && (
        <>
          <p role="alert">{t('offers.changed')}</p>
          <Button variant="main" onClick={() => again(week.seed)}>
            {t('offers.compareAgain')}
          </Button>
        </>
      )}
      {!view.finished && (
        <>
          <p>{t('offers.stopped')}</p>
          <Button onClick={() => again(week.seed)}>{t('offers.searchAgain')}</Button>
        </>
      )}
      {best ? (
        <>
          <Head view={view} />
          {asking && <p role="alert">{t('ui.week.replaces')}</p>}
          {/* A new button for each answer, and deaf at first (tapGuard). */}
          <Button
            key={search.run}
            data-late
            variant={view.finished ? 'main' : 'secondary'}
            disabled={stale}
            onClick={() => void accept(best.option)}
          >
            {t(asking === best.option ? 'ui.week.replace' : 'offers.use')}
          </Button>
          <Facts view={view} onPair={(option) => void accept(option)} />
          <Offers option={best.option} onWrong={(offer) => void wrong(offer)} />
          <Questions />
        </>
      ) : (
        <>
          <p>{t(view.finished ? 'offers.noBest' : 'offers.noBestLate')}</p>
          {result.problems.map((problem, at) => (
            <Card key={at}>
              <p>{problemText(problem, s)}</p>
            </Card>
          ))}
          {view.noWeek.map((chain) => (
            <p key={chain}>{t('offers.noWeek', { shop: names.shop(chain) })}</p>
          ))}
          {view.others.map(({ chain }) => (
            <p key={chain}>{t('offers.other.late', { shop: names.shop(chain) })}</p>
          ))}
        </>
      )}
      <Doubts view={view} />
      {best && (
        <details className={styles.fold}>
          <summary>{t('offers.dishes')}</summary>
          <PreviewDays plan={best.option.plan} days={days} />
        </details>
      )}
      <Button onClick={() => again(week.seed + 1)}>{t('offers.another')}</Button>
    </div>
  );
}

/** "Compare shops": the sheet "Build a week", which starts the comparison. */
function Start() {
  const shops = useSnapshot((s) => s.shops);
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const thisStart: DateStr = weekStartOf(today, s.settings.shoppingWeekday);
  const [weekStart, setWeekStart] = useState<DateStr | null>(null);
  return (
    <>
      <StateView
        text={t('offers.compareText')}
        action={
          <Button variant="main" onClick={() => setWeekStart(thisStart)}>
            {t('offers.compare')}
          </Button>
        }
      />
      {activeShops(shops).map(({ chain, name }) => (
        <SourceStatus key={chain} chain={chain} name={name} />
      ))}
      <Questions />
      <LinkButton to={SHOPS_PATH}>{t('offers.yourShops')}</LinkButton>
      {weekStart && (
        <BuildSheet
          key={weekStart}
          weekStart={weekStart}
          onClose={() => setWeekStart(null)}
          onNext={() => setWeekStart(addDays(thisStart, 7))}
        />
      )}
    </>
  );
}

export function RecommendationScreen() {
  const port = usePort();
  const today = useToday();
  const search = useSearch();
  const shops = useSnapshot((s) => activeShops(s.shops).length);
  const again = (week: WeekInput) => begin(port, today, week);
  return (
    <Screen title={t('offers.title')}>
      {search.state === 'running' ? (
        <Running key={search.run} shops={search.shops} progress={search.progress} />
      ) : search.state === 'done' ? (
        <Answer key={search.run} search={search} />
      ) : search.state === 'failed' ? (
        <StateView
          text={t('offers.failed')}
          action={<Button onClick={() => again(search.week)}>{t('offers.again')}</Button>}
        />
      ) : shops > 0 ? (
        <Start />
      ) : (
        <StateView
          text={t('offers.noShops')}
          action={<LinkButton to={SHOPS_PATH}>{t('offers.yourShops')}</LinkButton>}
        />
      )}
    </Screen>
  );
}
