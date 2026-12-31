// Step 2g owns this: the food selector of one person, for `FoodsScreen` and step
// 2a's first start. Stand-in: all foods in one list.
import { useState } from 'react';
import type { Id } from '../../domain/types.ts';
import { ProductName, Row, Rows } from '../base/index.ts';
import { useSnapshot } from '../port.ts';
import { FoodChoiceSheet } from './DontWant.tsx';

export function FoodSelector({ personId }: { personId: Id }) {
  const foods = useSnapshot((s) => [...s.ingredients.values()].filter((i) => !i.versionOf));
  const [open, setOpen] = useState<Id | null>(null);
  return (
    <>
      <Rows>
        {foods.map((food) => (
          <Row
            key={food.id}
            title={<ProductName ingredient={food} translate />}
            onClick={() => setOpen(food.id)}
          />
        ))}
      </Rows>
      <FoodChoiceSheet personId={personId} ingredientId={open} onClose={() => setOpen(null)} />
    </>
  );
}
