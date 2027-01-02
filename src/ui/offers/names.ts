import type { Id } from '../../domain/types.ts';
import { getLang } from '../../i18n/lang.ts';
import { useSnapshot } from '../port.ts';

/** Our own name of a food, in the language of the app. */
export function useFoodName(): (id: Id) => string {
  const ingredients = useSnapshot((s) => s.ingredients);
  return (id) => {
    const name = ingredients.get(id)?.name;
    return name ? (getLang() === 'de' ? name.de : name.en) : id;
  };
}
