import type { Recipe } from '../../domain/types.ts';
import { getLang } from '../../i18n/lang.ts';
import { dishTitle } from '../model/names.ts';
import styles from './base.module.css';

/** The only way a dish is named on screen: Persian dishes with their Latin name beside it. */
export function DishName({ recipe }: { recipe: Recipe }) {
  const latin = recipe.title.faLatin;
  return (
    <>
      <bdi lang={getLang() === 'de' ? 'de' : 'en'}>{dishTitle(recipe)}</bdi>
      {latin && latin !== dishTitle(recipe) && (
        <>
          {' '}
          <bdi lang="fa-Latn" className={styles.other}>
            {latin}
          </bdi>
        </>
      )}
    </>
  );
}
