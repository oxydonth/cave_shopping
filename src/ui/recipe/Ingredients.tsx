// The amounts of one dish, pot by pot, and what goes on the plate.
import type { Id, Ingredient, Meal, PersonProfile } from '../../domain/types.ts';
import { formatWeight } from '../../i18n/format.ts';
import { t } from '../../i18n/index.ts';
import { getLang } from '../../i18n/lang.ts';
import { ProductName, Row, Rows } from '../base/index.ts';
import { mealKey, type CookItem } from '../model/logic.ts';
import { personName } from '../model/names.ts';
import { groupOf, potGroups } from '../model/recipeView.ts';
import { pieceText } from './Amounts.tsx';
import styles from './recipe.module.css';

export const groupName = (group: string | null): string =>
  group === 'rice'
    ? t('ui.recipe.group.rice')
    : group === 'side'
      ? t('ui.recipe.group.side')
      : group === null
        ? t('ui.recipe.ingredients')
        : t('ui.recipe.group.main');

export const nameList = (names: string[]): string => new Intl.ListFormat(getLang()).format(names);

/** What each plate gets of a garnish, equal plates of one person together. */
function platesText(item: CookItem, meals: readonly Meal[], profiles: readonly PersonProfile[]): string {
  const counts = new Map<string, number>();
  for (const plate of item.plate ?? []) {
    const meal = meals.find((m) => mealKey(m) === plate.mealKey);
    const who = meal ? personName(profiles, meal.personId) : t('ui.recipe.guest');
    const text = `${who} ${formatWeight(plate.grams)}`;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }
  return [...counts].map(([text, n]) => (n > 1 ? `${n} × ${text}` : text)).join(' · ');
}

export function Ingredients({
  items,
  meals,
  profiles,
  ingredients,
}: {
  items: readonly CookItem[];
  meals: readonly Meal[];
  profiles: readonly PersonProfile[];
  ingredients: ReadonlyMap<Id, Ingredient>;
}) {
  const named = items.some((i) => !i.plate && i.group !== undefined);
  const sections = potGroups(items).map((group) => ({
    title: groupName(group),
    rows: items.filter((i) => !i.plate && groupOf(i, named) === group),
  }));
  const plate = items.filter((i) => i.plate);
  if (plate.length) sections.push({ title: t('ui.recipe.onPlate'), rows: plate });

  return sections.map(({ title, rows }) => (
    <section key={title} className={styles.section}>
      <h2>{title}</h2>
      <Rows label={title}>
        {rows.map((item) => {
          const without = item.plate
            ? meals.filter((m) => m.without?.includes(item.ingredientId)).map((m) => m.personId)
            : [];
          const notFor = [...new Set(without)].map((id) => personName(profiles, id));
          const details = [
            item.pieces === undefined ? '' : pieceText(item.pieces),
            item.plate?.length ? platesText(item, meals, profiles) : '',
          ].filter(Boolean);
          return (
            <Row
              key={item.ingredientId}
              title={<ProductName ingredient={ingredients.get(item.ingredientId)} translate />}
              detail={
                (details.length > 0 || notFor.length > 0) && (
                  <>
                    {details.map((detail) => (
                      <span key={detail} className={styles.line}>
                        {detail}
                      </span>
                    ))}
                    {notFor.length > 0 && (
                      <span className={styles.line}>{t('ui.recipe.notFor', { who: nameList(notFor) })}</span>
                    )}
                  </>
                )
              }
              value={formatWeight(item.grams)}
            />
          );
        })}
      </Rows>
    </section>
  ));
}
