// Example only (step 2b): today's meals, and the pieces that other folders give this page.
import { usePanels } from '../../app/SlotPanels.tsx';
import { formatDate, formatKcal } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { DishName, LinkButton, Row, Rows, Screen, StateView } from '../base/index.ts';
import { EatOutButton } from '../eating-out/index.ts';
import { mealKey, mealNutrition, SLOTS } from '../model/logic.ts';
import { dishTitle, personName } from '../model/names.ts';
import { planAt } from '../model/plans.ts';
import { cookPath, recipePath } from '../paths.ts';
import { useSnapshot, useToday } from '../port.ts';
import { StatusArea } from '../status/index.ts';

export function WeekScreen() {
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  const plan = planAt(s, today);
  const cards = usePanels('WeekCard', { weekStart: plan?.weekStart ?? today });
  const meals = (plan?.meals.filter((m) => m.date === today) ?? []).sort(
    (a, b) => SLOTS.indexOf(a.slot) - SLOTS.indexOf(b.slot) || a.personId.localeCompare(b.personId),
  );
  const recipeOf = (batchId?: string) =>
    s.recipes.get(plan?.batches.find((b) => b.id === batchId)?.recipeId ?? '');
  // Of today's uncooked dishes the one that takes longest.
  const [toCook] = (plan?.batches ?? [])
    .filter((b) => b.cookDate === today && !b.cooked)
    .sort((a, b) => (recipeOf(b.id)?.minutes.total ?? 0) - (recipeOf(a.id)?.minutes.total ?? 0));
  const dish = recipeOf(toCook?.id);

  return (
    <Screen
      title={t('ui.week')}
      actions={
        toCook &&
        dish && (
          <LinkButton variant="main" to={cookPath(toCook.id)}>
            {t('ui.week.cook', { dish: dishTitle(dish) })}
          </LinkButton>
        )
      }
    >
      <StatusArea />
      {cards}
      {!plan && <StateView text={t('ui.week.none')} />}
      {plan && (
        <>
          <h2>{t('ui.week.today', { day: formatDate(today, 'weekday') })}</h2>
          <EatOutButton date={today} />
          <Rows>
            {meals.map((meal) => {
              const recipe = recipeOf(meal.batchId);
              return (
                <Row
                  key={mealKey(meal)}
                  to={recipe && recipePath(recipe.id, meal.batchId)}
                  title={
                    recipe ? (
                      <DishName recipe={recipe} />
                    ) : (
                      t(meal.kind === 'eatenOut' ? 'ui.week.eatingOut' : 'ui.week.skipped')
                    )
                  }
                  detail={`${t(`ui.week.${meal.slot}`)} · ${personName(s.profiles, meal.personId)}`}
                  value={
                    recipe &&
                    formatKcal(mealNutrition(plan, mealKey(meal), s.recipes, s.ingredients, s.people).kcal)
                  }
                />
              );
            })}
          </Rows>
        </>
      )}
    </Screen>
  );
}
