import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
});

/** Adas Polo on Saturday: rice and a main pot, barberries on the plate. */
const BATCH = 'plan-1-6-dinner';

const show = (port: FakePort, batch = BATCH) =>
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [`/weigh/${batch}`] })} />
    </PortProvider>,
  );

const text = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, '').replaceAll('\u00a0', ' ');
const pot = (name: string) => within(screen.getByRole('group', { name }));
const weigh = async (group: string, potId: string, reading: string) => {
  await userEvent.selectOptions(pot(group).getByRole('combobox'), potId);
  const field = pot(group).getByLabelText(/The scale reads/);
  await userEvent.clear(field);
  await userEvent.type(field, reading);
};
const mark = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Mark as cooked' });

describe('weighing', () => {
  it('gives each plate its grams, one pot per group', async () => {
    const port = createFakePort();
    show(port);
    expect(text()).toContain('Rice 55%');
    await weigh('Rice', 'pot-small', '1620');
    await weigh('Main pot', 'pot-large', '2450');
    // 800 g of rice and 1000 g of the rest, shared 55 to 45.
    expect(text()).toContain('990 g');
    expect(text()).toContain('Rice 440 g');
    expect(text()).toContain('Main pot 550 g');
    expect(text()).toContain('810 g');
    await userEvent.click(mark());
    expect(port.changes.at(-1)).toMatchObject({
      kind: 'cookBatch',
      logs: [
        { group: 'rice', netGrams: 800, potId: 'pot-small' },
        { group: 'main', netGrams: 1000, potId: 'pot-large' },
      ],
    });
  });

  it('keeps percentages for a pot that is not weighed', async () => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', '1620');
    expect(text()).toContain('Rice 440 g');
    expect(text()).toContain('Main pot 55%');
    await userEvent.click(mark());
    expect(port.changes.at(-1)).toMatchObject({
      logs: [{ group: 'rice', netGrams: 800 }],
    });
  });

  it('reads Persian digits', async () => {
    show(createFakePort());
    await weigh('Rice', 'pot-small', '۱۶۲۰');
    expect(text()).toContain('800 g of food');
  });

  it('blocks a reading that is not more than the pot, and doubts a strange one', async () => {
    show(createFakePort());
    await weigh('Rice', 'pot-large', '1450');
    expect(text()).toContain('That is not more than the empty pot (1450 g).');
    expect(mark().disabled).toBe(true);
    await weigh('Rice', 'pot-large', '1500');
    expect(text()).toContain('Right pot?');
    expect(mark().disabled).toBe(false);
  });

  it('does not lose a reading without a pot', async () => {
    show(createFakePort());
    await userEvent.type(pot('Rice').getByLabelText(/The scale reads/), '1600');
    expect(text()).toContain('Choose the pot');
    expect(mark().disabled).toBe(true);
  });

  it('takes a new pot with its empty weight', async () => {
    const port = createFakePort();
    show(port);
    await userEvent.selectOptions(pot('Rice').getByRole('combobox'), 'new');
    await userEvent.type(pot('Rice').getByLabelText('Name of the pot'), 'Blue pot');
    await userEvent.type(pot('Rice').getByLabelText('It weighs, empty'), '900');
    await userEvent.click(pot('Rice').getByRole('button', { name: 'Add this pot' }));
    expect(port.changes.at(-1)).toMatchObject({
      kind: 'savePot',
      patch: { name: 'Blue pot', emptyGrams: 900 },
    });
    await userEvent.type(pot('Rice').getByLabelText(/The scale reads/), '1700');
    expect(text()).toContain('800 g of food');
  });

  it('shows the saved plates, takes the pots used last and saves a correction', async () => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', '1620');
    await userEvent.click(mark());
    cleanup();
    localStorage.clear();
    show(port);
    expect(text()).toContain('Cooked on');
    expect(text()).toContain('Rice 440 g');
    expect((pot('Rice').getByRole('combobox') as HTMLSelectElement).value).toBe('pot-small');
    expect(screen.queryByRole('button', { name: 'Save weights' })).toBeNull();
    await weigh('Main pot', 'pot-large', '2450');
    await userEvent.click(screen.getByRole('button', { name: 'Save weights' }));
    expect(port.getSnapshot().cookLogs.find((l) => l.batchId === BATCH && l.group === 'main')).toMatchObject({
      netGrams: 1000,
      potId: 'pot-large',
    });
    expect(screen.queryByRole('button', { name: 'Save weights' })).toBeNull();
  });

  /** Kim goes without the barberries, and two guests eat too. */
  const withGuests = async (port: FakePort) => {
    const plan = port.getSnapshot().plans[0]!;
    await port.remote({
      opId: 'guests',
      kind: 'savePlan',
      plan: {
        ...plan,
        meals: plan.meals.map((m) =>
          m.batchId === BATCH && m.personId === 'person-b' ? { ...m, without: ['barberry'] } : m,
        ),
        guests: [{ date: '2027-01-09', slot: 'dinner', batchId: BATCH, servings: 2 }],
      },
      chains: [],
    });
  };

  it('says who goes without, and lists the guests', async () => {
    const port = createFakePort();
    await withGuests(port);
    // Cooked already: of a pot still to cook, more would be cooked for the guests.
    // By an app from before records of cooking: such a pot is shown from its rows.
    await port.remote({
      opId: 'cooked',
      kind: 'rows',
      puts: [{ table: 'batches', id: BATCH, patch: { cookedOn: FAKE_TODAY } }],
    });
    show(port);
    expect(text()).toContain('+ Berberitzen –, without');
    expect(text()).toContain('Guests, Saturday dinner: 2 servings');
  });

  it('lets the saved weights win over an old draft of this phone', async () => {
    const port = createFakePort();
    show(port);
    await weigh('Rice', 'pot-small', '1620');
    cleanup();
    // The other phone weighs and marks it.
    await port.remote({
      opId: 'other',
      kind: 'cookBatch',
      batches: [{ batchId: BATCH, uses: [] }],
      logs: [{ batchId: BATCH, group: 'rice', cookedOn: FAKE_TODAY, netGrams: 500, potId: 'pot-large' }],
    });
    show(port);
    expect(text()).toContain('500 g of food');
    expect(screen.queryByRole('button', { name: 'Save weights' })).toBeNull();
  });

  it('has one heading and says so for a batch that is gone', () => {
    show(createFakePort(), 'no-such-batch');
    expect(text()).toContain('This dish is not there.');
  });
});
