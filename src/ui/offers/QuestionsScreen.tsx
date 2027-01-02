// The offers the app is not sure of, one after the other. One tap answers, and the answer is
// remembered: until then the offer is never used.
import { useState } from 'react';
import { aliases } from '../../data/ingredients/aliases.ts';
import type { Id, Offer, Question } from '../../domain/types.ts';
import { formatDate, formatMoney } from '../../i18n/format.ts';
import { t, tn } from '../../i18n/index.ts';
import { Button, Card, Field, LinkButton, Screen, StateView } from '../base/index.ts';
import { searchItems } from '../model/inventory.ts';
import { usePort, useSnapshot, useToday } from '../port.ts';
import { save } from '../week/index.ts';
import { useFoodName } from './names.ts';
import styles from './offers.module.css';
import { CheckPack, OfferProduct } from './Product.tsx';
import { askedFoods, decide, openQuestions } from './questions.ts';

/** More names than this and the word typed is too short. */
const FOUND = 6;

/** "Something else": the food is typed, and then tapped. */
function Other({ onPick }: { onPick: (id: Id) => void }) {
  const ingredients = useSnapshot((s) => s.ingredients);
  const foodName = useFoodName();
  const [text, setText] = useState('');
  const found = text.trim().length < 2 ? [] : searchItems(text, ingredients, aliases, []).slice(0, FOUND);
  return (
    <>
      <Field label={t('offers.questionSearch')} value={text} onChange={setText} dir="auto" />
      {found.map(({ ingredientId }) => (
        <Button key={ingredientId} onClick={() => onPick(ingredientId!)}>
          {foodName(ingredientId!)}
        </Button>
      ))}
    </>
  );
}

function OfferCard({ offer }: { offer: Offer }) {
  const shop = useSnapshot((s) => s.shops.find((one) => one.chain === offer.chain)?.name ?? offer.chain);
  return (
    <Card title={shop}>
      <p>
        <OfferProduct offer={offer} />
        <span className={styles.line}>
          {[
            formatMoney(offer.priceCents),
            offer.condition !== 'none' && t(`offers.row.${offer.condition}`),
            t('offers.questionUntil', { day: formatDate(offer.validTo, 'day') }),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        <CheckPack />
      </p>
    </Card>
  );
}

function Asked({ question, onLater }: { question: Question; onLater: () => void }) {
  const port = usePort();
  const me = useSnapshot((s) => s.me);
  const offer = useSnapshot((s) => s.offers.find((one) => one.id === question.offerId));
  const ingredients = useSnapshot((s) => s.ingredients);
  const s = useSnapshot((snapshot) => snapshot);
  const foodName = useFoodName();
  const [isOther, setOther] = useState(false);
  if (!offer) return null;
  const ours = askedFoods(s);
  const answer = (id: Id | null) => {
    const food = id ? (ingredients.get(id) ?? null) : null;
    const change = { kind: 'rows' as const, puts: [decide(offer, food, me)] };
    void save(port, change, t('offers.answered'));
  };
  return (
    <div className={styles.block}>
      <OfferCard offer={offer} />
      <h2>{t('offers.questionWhat')}</h2>
      {question.suggested
        .filter((id) => ours.has(id))
        .map((id, n) => (
          <Button key={id} variant={n === 0 ? 'main' : undefined} onClick={() => answer(id)}>
            {t('offers.questionYes', { food: foodName(id) })}
          </Button>
        ))}
      <Button onClick={() => answer(null)}>{t('offers.notThis')}</Button>
      {isOther ? (
        <Other onPick={answer} />
      ) : (
        <Button onClick={() => setOther(true)}>{t('offers.questionOther')}</Button>
      )}
      <Button variant="quiet" onClick={onLater}>
        {t('offers.questionLater')}
      </Button>
    </div>
  );
}

/** Asked in one go, what could save the most first; more only when somebody wants them. */
const AT_ONCE = 5;

export function QuestionsScreen() {
  const s = useSnapshot((snapshot) => snapshot);
  const today = useToday();
  const [later, setLater] = useState<ReadonlySet<string>>(new Set());
  const waiting = openQuestions(s, today).filter((question) => !later.has(question.offerId));
  const nextOnes = () => waiting.slice(0, AT_ONCE).map((question) => question.offerId);
  const [batch, setBatch] = useState(nextOnes);
  const open = waiting.filter((question) => batch.includes(question.offerId));
  const question = open[0];
  return (
    <Screen title={t('offers.questions')} back="/offers">
      {question ? (
        <>
          <p>{tn('offers.questionsLeft', open.length)}</p>
          <Asked
            key={question.offerId}
            question={question}
            onLater={() => setLater(new Set(later).add(question.offerId))}
          />
          {/* Below the answers, which should be in sight at once. */}
          <p>{t('offers.questionsStop')}</p>
        </>
      ) : waiting.length > 0 ? (
        <Button variant="main" onClick={() => setBatch(nextOnes())}>
          {t('offers.questionsMore')}
        </Button>
      ) : (
        <StateView
          text={t('offers.questionsNone')}
          action={<LinkButton to="/offers">{t('offers.questionsDone')}</LinkButton>}
        />
      )}
    </Screen>
  );
}
