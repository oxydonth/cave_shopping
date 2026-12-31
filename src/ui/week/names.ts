// Names that several parts of the week use.
import type { Id, Ingredient } from '../../domain/types.ts';
import { getLang } from '../../i18n/lang.ts';

export const foodName = (ingredients: ReadonlyMap<Id, Ingredient>, id: Id): string =>
  ingredients.get(id)?.name[getLang() === 'de' ? 'de' : 'en'] ?? '';

/** A word inside a sentence: German keeps its capitals. */
export const inSentence = (word: string): string =>
  getLang() === 'de' ? word : word.toLocaleLowerCase(getLang());

export const foodNames = (ingredients: ReadonlyMap<Id, Ingredient>, ids: readonly Id[]): string =>
  ids.map((id) => inSentence(foodName(ingredients, id))).join(', ');
