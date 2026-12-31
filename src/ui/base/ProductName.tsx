import type { Ingredient } from '../../domain/types.ts';
import { getLang } from '../../i18n/lang.ts';

/**
 * A food as the shop writes it (German), with the English name after it while the app is
 * English. Without an ingredient, `text` as it was typed.
 */
export function ProductName({
  ingredient,
  text,
  translate = false,
}: {
  ingredient?: Ingredient;
  text?: string;
  translate?: boolean;
}) {
  if (!ingredient) return <bdi dir="auto">{text}</bdi>;
  return (
    <>
      <bdi lang="de">{ingredient.name.de}</bdi>
      {translate && getLang() === 'en' && ingredient.name.en !== ingredient.name.de && (
        <>
          {' · '}
          <bdi lang="en">{ingredient.name.en}</bdi>
        </>
      )}
    </>
  );
}
