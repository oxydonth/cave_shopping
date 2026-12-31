// Every base component on one page, `#/kit` in the e2e build: for the size,
// contrast and screenshot checks. Its texts are samples, not messages.
import { useState } from 'react';
import {
  Badge,
  Button,
  Card,
  CheckRow,
  Field,
  NumberField,
  Row,
  Rows,
  Screen,
  Segments,
  SelectField,
  Sheet,
  showBar,
  StateView,
  Stepper,
  SyncLabel,
} from '../base/index.ts';
import { DishName } from '../base/DishName.tsx';
import { ProductName } from '../base/ProductName.tsx';
import { ingredients, recipes } from './data.ts';

export function Gallery() {
  const [open, setOpen] = useState(false);
  const [ticked, setTicked] = useState(true);
  const [count, setCount] = useState(2);
  const [choice, setChoice] = useState<'none' | 'small' | 'normal'>('small');
  const [text, setText] = useState('');
  const [grams, setGrams] = useState<number | null>(1290);
  return (
    <Screen
      title="Base components"
      back="/week"
      end={<Button variant="quiet">Eat out</Button>}
      actions={
        <Button variant="main" onClick={() => showBar({ message: 'Ghormeh moves to Friday.', undo: 'x' })}>
          Cook Herb and noodle soup
        </Button>
      }
    >
      <SyncLabel
        sync={{ server: 'unreachable', unsent: 3, lastSync: '2027-01-06T12:10:00Z' }}
        today="2027-01-06"
      />
      <Rows label="Dishes">
        <Row
          title={<DishName recipe={recipes.get('ash')!} />}
          detail="Lunch · Robin"
          value="560 kcal"
          badges={
            <>
              <Badge>leftovers</Badge>
              <Badge tone="good">cooked</Badge>
              <Badge tone="warn">without walnuts</Badge>
              <Badge tone="bad">does not fit</Badge>
            </>
          }
          onClick={() => setOpen(true)}
        />
        <CheckRow
          title={<ProductName ingredient={ingredients.get('chicken')} translate />}
          detail="2 × 600 g"
          checked={ticked}
          onChange={setTicked}
          end={<Button aria-label="More for chicken">⋯</Button>}
        />
        <CheckRow title={<ProductName text="Kitchen paper" />} checked={false} onChange={() => {}} />
        <Row title="Settings" to="/settings" />
      </Rows>
      <Card title="Yesterday as planned?">
        <Button>Yes</Button>
        <Button variant="quiet">Not quite</Button>
        <Button variant="danger">Delete all data</Button>
        <Button disabled>Build</Button>
      </Card>
      <Segments
        label="Freezer space"
        value={choice}
        onChange={setChoice}
        options={[
          { value: 'none', label: 'None' },
          { value: 'small', label: 'Small' },
          { value: 'normal', label: 'Normal' },
        ]}
      />
      <Stepper label="Guests" value={count} onChange={setCount} max={8} />
      <Field label="Name" value={text} onChange={setText} hint="As the other person sees it." />
      <NumberField label="The scale reads" value={grams} onChange={setGrams} suffix="g" />
      <SelectField label="Pot" value="a" onChange={() => {}} options={[{ value: 'a', label: 'Large pot' }]} />
      <StateView text="Nothing to buy." action={<Button>Add</Button>} />
      <Sheet
        open={open}
        title="Herb and noodle soup"
        onClose={() => setOpen(false)}
        footer={<Button variant="main">Swap</Button>}
      >
        <Button>Recipe</Button>
        <Button>Eat out</Button>
        <Button onClick={() => showBar({ message: 'Skipped.', undo: 'x' })}>Skip</Button>
      </Sheet>
    </Screen>
  );
}
