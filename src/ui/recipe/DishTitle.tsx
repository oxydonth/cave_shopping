// A long dish name under large text takes its own line instead of a narrow column beside "Back".
import type { Recipe } from '../../domain/types.ts';
import { DishName } from '../base/index.ts';
import styles from './recipe.module.css';

export const DishTitle = ({ recipe }: { recipe: Recipe }) => (
  <span className={styles.title}>
    <DishName recipe={recipe} />
  </span>
);
