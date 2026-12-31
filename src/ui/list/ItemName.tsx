// A food as it stands on the shelf, German first and larger; typed text as typed.
import type { Ingredient, ListItem } from '../../domain/types.ts';
import { ProductName } from '../base/index.ts';
import { getLang } from '../../i18n/lang.ts';
import styles from './list.module.css';

export function ItemName({ item, ingredient }: { item: ListItem; ingredient?: Ingredient }) {
  if (!ingredient) return <ProductName text={item.text} />;
  const { de, en } = ingredient.name;
  return (
    <>
      <ProductName ingredient={ingredient} />
      {getLang() === 'en' && en !== de && (
        <>
          {' '}
          <bdi lang="en" className={styles.english}>
            {en}
          </bdi>
        </>
      )}
    </>
  );
}

/** For labels that are plain strings. */
export const plainName = (item: ListItem, ingredient?: Ingredient): string =>
  ingredient?.name.de ?? item.text;
