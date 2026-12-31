import { useSnapshot, useToday } from '../port.ts';
import { context, type Done } from './meals.ts';
import { effects } from './told.ts';
import type { EatOutOption } from '../model/logic.ts';
import styles from './eating-out.module.css';

/** What an answer does beyond its one sentence, a line each. */
export function Effects({ done, option }: { done: Done; option: EatOutOption }) {
  const today = useToday();
  const s = useSnapshot((snapshot) => snapshot);
  return (
    <>
      {effects(s, today, done, option, context(s, today, done.before)).map((line) => (
        <span key={line} className={styles.effect}>
          {line}
        </span>
      ))}
    </>
  );
}
