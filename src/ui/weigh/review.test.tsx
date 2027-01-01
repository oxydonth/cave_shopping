// What must not get lost or be mixed up: readings, ticks, plates for guests, and two
// phones that mark the same pot.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { WeekPlan } from '../../domain/types.ts';
import { openMemorySync, rowId, type MemorySync } from '../../sync/index.ts';
import { applyChange } from '../changes.ts';
import { ingredients, recipes } from '../fake/data.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { rowsOf, setupOf } from '../fake/scenarios.ts';
import { stockItems, toWrites } from '../model/inventory.ts';
import { PortProvider, type Change } from '../port.ts';
import slot from '../slot.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** Adas Polo on Saturday: rice and a main pot, for both. */
const BATCH = 'plan-1-6-dinner';
/** Today's dinner: one pot. */
const ONE_POT = 'plan-1-3-dinner';

const show = (port: FakePort, path = `/weigh/${BATCH}`) =>
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [path] })} />
    </PortProvider>,
  );

const text = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, '').replaceAll('\u00a0', ' ');
const pot = (name: string) => within(screen.getByRole('group', { name }));
const reading = (group: string) => pot(group).getByLabelText<HTMLInputElement>(/The scale reads/);
const type = async (group: string, value: string) => {
  await userEvent.clear(reading(group));
  await userEvent.type(reading(group), value);
};
const weigh = async (group: string, potId: string, value: string) => {
  await userEvent.selectOptions(pot(group).getByRole('combobox'), potId);
  await type(group, value);
};
const mark = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as cooked' });
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }));

const change = (port: FakePort, edit: (plan: WeekPlan) => Partial<WeekPlan>) => {
  const plan = port.getSnapshot().plans.find((p) => p.id === 'plan-1')!;
  return port.remote({ opId: 'edit', kind: 'savePlan', plan: { ...plan, ...edit(plan) }, chains: [] });
};
const swap = (port: FakePort, recipeId: string) =>
  change(port, (plan) => ({
    batches: plan.batches.map((b) => (b.id === BATCH ? { ...b, recipeId } : b)),
  }));

describe('a reading at the scale', () => {
  it.each([
    ['1620,5', 800.5],
    ['1620.5', 800.5],
    ['1620 g', 800],
    ['1620g', 800],
    ['۱۶۲۰', 800],
  ])('takes %s', async (typed, netGrams) => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', typed);
    await userEvent.click(mark());
    expect(port.changes.at(-1)).toMatchObject({ logs: [{ group: 'rice', netGrams }] });
  });

  it.each(['abc', 'g', '16 20', '1620 kg'])('blocks "cooked" while it says %s', async (typed) => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', typed);
    expect(text()).toContain('Please enter a number.');
    expect(mark().disabled).toBe(true);
    // Also on the cooking page, which would otherwise drop it.
    cleanup();
    show(port, `/cook/${BATCH}`);
    expect(mark().disabled).toBe(true);
    expect(screen.getByRole('link', { name: 'Check the scale readings' })).toBeTruthy();
  });

  it('goes with "cooked" when it is marked on the cooking page', async () => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', '1620');
    cleanup();
    show(port, `/cook/${BATCH}`);
    await userEvent.click(mark());
    expect(port.changes.at(-1)).toMatchObject({
      kind: 'cookBatch',
      logs: [{ group: 'rice', netGrams: 800, potId: 'pot-small' }],
    });
  });

  it('is still offered when the other phone marked the pot without it', async () => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', '1620');
    cleanup();
    await port.remote({
      opId: 'other',
      kind: 'cookBatch',
      batches: [{ batchId: BATCH, uses: [] }],
      logs: [{ batchId: BATCH, group: '', cookedOn: FAKE_TODAY, netGrams: null, potId: null }],
    });
    show(port);
    expect(reading('Rice').value).toBe('1620');
    await click('Save weights');
    expect(port.getSnapshot().cookLogs).toContainEqual(
      expect.objectContaining({ batchId: BATCH, group: 'rice', netGrams: 800 }),
    );
  });

  it('does not go to the pot chosen before while a new one is being entered', async () => {
    const port = createFakePort();
    show(port);
    await userEvent.selectOptions(pot('Rice').getByRole('combobox'), 'pot-small');
    await userEvent.selectOptions(pot('Rice').getByRole('combobox'), 'new');
    await type('Rice', '1700');
    expect(mark().disabled).toBe(true);
  });
});

describe('a dish swapped under the cook', () => {
  const ticks = () =>
    within(screen.getByRole('list', { name: 'Steps' }))
      .getAllByRole('button')
      .filter((b) => b.getAttribute('aria-pressed') === 'true');
  const start = async (port: FakePort) => {
    show(port, `/cook/${BATCH}`);
    await userEvent.click(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('button')[0]!);
    cleanup();
    show(port);
    await weigh('Rice', 'pot-small', '1620');
    cleanup();
  };

  it('keeps no tick and no reading, and says so until it is read', async () => {
    const port = createFakePort();
    await start(port);
    await swap(port, 'lentil-soup');
    for (let visit = 0; visit < 2; visit++) {
      show(port, `/cook/${BATCH}`);
      expect(ticks()).toHaveLength(0);
      expect(text()).toContain('Another dish now');
      cleanup();
    }
    show(port);
    expect(text()).toContain('Another dish now');
    expect(screen.getByLabelText<HTMLInputElement>(/The scale reads/).value).toBe('');
    await click('Got it');
    expect(text()).not.toContain('Another dish now');
    cleanup();
    show(port, `/cook/${BATCH}`);
    expect(text()).not.toContain('Another dish now');
  });

  it('says so also while the cooking page is open', async () => {
    const port = createFakePort();
    show(port, `/cook/${BATCH}`);
    await userEvent.click(within(screen.getByRole('list', { name: 'Steps' })).getAllByRole('button')[0]!);
    await act(() => swap(port, 'lentil-soup'));
    expect(ticks()).toHaveLength(0);
    expect(text()).toContain('Another dish now');
  });
});

describe('plates', () => {
  const guests = (port: FakePort, scale: number, shares: [number, number]) =>
    change(port, (plan) => ({
      batches: plan.batches.map((b) => (b.id === BATCH ? { ...b, scale } : b)),
      meals: plan.meals.map((m) =>
        m.batchId === BATCH ? { ...m, share: shares[m.personId === 'person-a' ? 0 : 1] } : m,
      ),
      guests: [{ date: '2027-01-09', slot: 'dinner', batchId: BATCH, servings: 2 }],
    }));
  const weighBoth = async () => {
    await weigh('Rice', 'pot-small', '1620');
    await weigh('Main pot', 'pot-large', '2450');
  };
  const guestRow = () =>
    screen
      .getByText(/Guests,/)
      .closest('li')!
      .textContent!.replaceAll('\u00a0', ' ');

  it('gives guests their servings of the pot', async () => {
    const port = createFakePort();
    // 4 servings are cooked, so 2 guest servings are half.
    await guests(port, 2, [0.3, 0.2]);
    show(port);
    await weighBoth();
    expect(guestRow()).toContain('900 g');
    expect(text()).toContain('Rice 240 g');
    expect(text()).toContain('Main pot 300 g');
    expect(text()).not.toContain('Not in the plan');
  });

  it('shrinks every plate when more is planned than the pot holds', async () => {
    const port = createFakePort();
    // Cooked already: of a pot still to cook, more would be cooked instead.
    // By an app from before records of cooking: such a pot is shown from its rows.
    await port.remote({
      opId: 'cooked',
      kind: 'rows',
      puts: [{ table: 'batches', id: BATCH, patch: { cookedOn: FAKE_TODAY } }],
    });
    // Both phones added guests: twice the pot is asked for.
    await guests(port, 1, [0.55, 0.45]);
    show(port);
    await weighBoth();
    expect(text()).toContain('Rice 220 g');
    expect(text()).toContain('Rice 180 g');
    expect(guestRow()).toContain('900 g');
  });
});

describe('marking', () => {
  it.each([`/cook/${BATCH}`, `/weigh/${BATCH}`])('%s moves the focus to the confirmation', async (path) => {
    show(createFakePort(), path);
    await userEvent.click(mark());
    expect(document.activeElement?.textContent).toMatch(/^Cooked on/);
  });

  // An opened pack of rice keeps three days. Alone, the big one is opened; with rice
  // needed again next week, the small one, so that the big one stays sealed.
  it('takes the lot that keeps the food of another week', async () => {
    const lots = async (other: boolean) => {
      const port = createFakePort();
      const { stock } = port.getSnapshot();
      const rice = stock.find((s) => s.ingredientId === 'rice')!;
      const sealed = (id: string, grams: number, useBy: string) =>
        ({ ...rice, id, grams, opened: false, useBy }) as const;
      const shelf = [sealed('big', 1000, '2027-03-01'), sealed('small', 300, '2027-06-01')];
      if (other) {
        await port.remote({
          opId: 'other',
          kind: 'savePlan',
          plan: {
            id: 'plan-other',
            weekStart: '2027-01-09',
            shoppingDay: '2027-01-09',
            batches: [{ id: 'other', recipeId: 'adas-polo', scale: 2.5, cookDate: '2027-01-11' }],
            meals: [
              {
                personId: 'person-a',
                date: '2027-01-11',
                slot: 'dinner',
                kind: 'batch',
                batchId: 'other',
                share: 1,
              },
            ],
            guests: [],
          },
          chains: [],
        });
      }
      let from: unknown;
      let made = port.getSnapshot();
      const shelved: FakePort = {
        ...port,
        getSnapshot: () => {
          const s = port.getSnapshot();
          if (s !== from) {
            from = s;
            made = { ...s, stock: shelf };
          }
          return made;
        },
      };
      show(shelved, `/cook/${BATCH}`);
      await userEvent.click(mark());
      cleanup();
      const sent = port.changes.at(-1) as Extract<Change, { kind: 'cookBatch' }>;
      return sent.batches[0]!.uses.map((u) => u.lotId);
    };
    expect(await lots(false)).toEqual(['big']);
    expect(await lots(true)).toEqual(['small']);
  });
});

describe('both phones mark the same pot offline', () => {
  type Cook = Extract<Change, { kind: 'cookBatch' }>;
  /** The rows one phone sends for its mark. */
  const sent = ({ opId, batches, logs }: Cook) => [
    ...batches.map((b) => ({ table: 'batches', id: b.batchId, patch: { cookedOn: logs[0]!.cookedOn } })),
    ...logs.map(({ netGrams, ...log }) => ({
      table: 'cook_logs',
      id: rowId('cook_logs', log),
      patch: { ...log, netG: netGrams },
    })),
    ...(toWrites(
      batches.map((b) => ({ do: 'cook' as const, ...b })),
      [],
      [],
      new Map(),
      opId,
      FAKE_TODAY,
    ) as { table: string; id: string; patch: Record<string, unknown> }[]),
  ];
  const phone = async (mine: Cook): Promise<MemorySync> => {
    const sync = openMemorySync({
      me: 'person-a',
      signedIn: true,
      rows: rowsOf(setupOf('week', FAKE_TODAY), FAKE_TODAY),
    });
    await applyChange(sync, mine, FAKE_TODAY, { ingredients, recipes });
    return sync;
  };
  const stock = (sync: MemorySync) =>
    stockItems(sync.snapshot().lots, sync.snapshot().moves, ingredients, FAKE_TODAY).map((s) => [
      s.id,
      s.grams,
    ]);

  it('counts once and keeps the weight, whoever was later', async () => {
    const first = createFakePort();
    show(first, `/weigh/${ONE_POT}`);
    await userEvent.selectOptions(screen.getByRole('combobox'), 'pot-small');
    await userEvent.type(screen.getByLabelText(/The scale reads/), '1620');
    await userEvent.click(mark());
    cleanup();
    localStorage.clear();
    const second = createFakePort();
    show(second, `/cook/${ONE_POT}`);
    await userEvent.click(mark());
    const weighed = first.changes.at(-1) as Cook;
    const unweighed = { ...(second.changes.at(-1) as Cook), opId: 'second' };
    expect(weighed.batches[0]!.uses.length).toBeGreaterThan(0);

    for (const [mine, theirs] of [
      [weighed, unweighed],
      [unweighed, weighed],
    ] as const) {
      const sync = await phone(mine);
      const alone = stock(sync);
      sync.receive(sent(theirs) as Parameters<MemorySync['receive']>[0]);
      expect(stock(sync)).toEqual(alone);
      const logs = sync.snapshot().cookLogs.filter((l) => l.batchId === ONE_POT);
      expect(logs.filter((l) => l.netGrams !== null)).toEqual([expect.objectContaining({ netGrams: 800 })]);
      expect(sync.snapshot().plans[0]!.batches.find((b) => b.id === ONE_POT)!.cooked).toBe(true);
    }
  });
});

describe('the screen', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'wakeLock');
  });

  it('asks again for a lock dropped while the page shows, and gives up saying so', async () => {
    const locks: (EventTarget & { released: boolean; release: () => Promise<void> })[] = [];
    let refuse = false;
    const request = vi.fn(async () => {
      if (refuse) throw new DOMException('no', 'NotAllowedError');
      const lock = Object.assign(new EventTarget(), { released: false, release: async () => {} });
      locks.push(lock);
      return lock;
    });
    Object.defineProperty(navigator, 'wakeLock', { configurable: true, value: { request } });
    const drop = () =>
      act(async () => {
        const lock = locks.at(-1)!;
        lock.released = true;
        lock.dispatchEvent(new Event('release'));
      });
    await act(async () => void show(createFakePort(), `/cook/${BATCH}`));
    expect(text()).toContain('The screen stays on');
    await drop();
    expect(request).toHaveBeenCalledTimes(2);
    expect(text()).toContain('The screen stays on');
    refuse = true;
    await drop();
    expect(text()).not.toContain('The screen stays on');
    expect(text()).toContain('Your phone may turn the screen off.');
  });
});
