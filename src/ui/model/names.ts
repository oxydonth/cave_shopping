import type { Id, Recipe } from '../../domain/types.ts';
import { getLang } from '../../i18n/lang.ts';

/** For sentences and labels; on its own a name is shown with `<DishName>`. */
export const dishTitle = (recipe: Recipe): string => (getLang() === 'de' ? recipe.title.de : recipe.title.en);

export const personName = (profiles: readonly { personId: Id; displayName: string }[], id: Id): string =>
  profiles.find((p) => p.personId === id)?.displayName ?? '';
