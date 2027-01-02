// The questions about offers that the matcher is not sure of, over the fake port.
import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { SlotsContext } from '../../app/slot-context.ts';
import type { Write } from '../../domain/types.ts';
import { createFakePort, type FakePort } from '../fake/index.tsx';
import { PortProvider } from '../port.ts';
import { askedFoods, openQuestions } from './questions.ts';
import slot from './slot.tsx';

const TODAY = '2027-01-06';

afterEach(cleanup);

const offer = (chain: string, id: string, title: string, priceCents: number, grams: number): Write => ({
  table: 'manual_offers',
  id,
  patch: {
    chain,
    title,
    priceCents,
    pack: { amount: grams, unit: 'g', loose: false },
    packCount: 1,
    packText: `${grams} g`,
    validFrom: '2027-01-04',
    validTo: '2027-01-09',
    condition: 'none',
    source: 'manual',
    fetchedAt: '2027-01-06T05:00:00.000Z',
  },
});

/** Two titles with a word that the matcher does not know, and one that it does. */
const OFFERS = [
  offer('aldi', 'q1', 'Möhren Wunderland', 49, 1000),
  offer('aldi', 'q2', 'Haferflocken Zauber', 59, 500),
  offer('aldi', 'q3', 'Speisezwiebeln', 179, 2500),
];

async function withOffers(puts: Write[] = OFFERS): Promise<FakePort> {
  const port = createFakePort('real', { today: TODAY });
  await port.dispatch({ opId: crypto.randomUUID(), kind: 'rows', puts });
  return port;
}

function open(port: FakePort, path = '/offers/questions') {
  const router = createMemoryRouter(slot.routes, { initialEntries: [path] });
  render(
    <SlotsContext value={[slot]}>
      <PortProvider port={port} today={TODAY}>
        <RouterProvider router={router} />
      </PortProvider>
    </SlotsContext>,
  );
  return userEvent.setup();
}

const text = () => document.body.textContent!.replace(/[\u2068\u2069]/g, '');
const answers = (port: FakePort) =>
  [...port.getSnapshot().decisions].map(([key, d]) => [key.split('|')[0], d.verdict, d.ingredientIds.length]);
const questions = (port: FakePort) => openQuestions(port.getSnapshot(), TODAY);

describe('the questions about offers', () => {
  it('asks only about offers the matcher is not sure of, of shops that are on', async () => {
    const port = await withOffers([...OFFERS, offer('netto', 'q4', 'Möhren Traumland', 49, 1000)]);
    expect(questions(port).map((q) => q.offerId)).toHaveLength(2);
    expect(questions(port).map((q) => q.offerId)).not.toContain('q4');
    // Foods of dishes that nobody may eat are not asked about.
    const s = port.getSnapshot();
    const nobody = { ...s, people: [] };
    expect(askedFoods(s).size).toBeGreaterThan(0);
    expect(askedFoods(nobody).size).toBe(0);
    expect(openQuestions(nobody, TODAY)).toEqual([]);
  });

  it('shows one after the other with the shop’s own words, and one tap remembers', async () => {
    const port = await withOffers();
    const first = questions(port)[0]!;
    const user = open(port);
    expect(text()).toContain('2 questions left');
    const title = port.getSnapshot().offers.find((one) => one.id === first.offerId)!.title;
    expect(text()).toContain(title);
    await user.click(screen.getAllByRole('button', { name: /^Use it as/ })[0]!);
    expect(answers(port)).toEqual([['aldi', 'is', 1]]);
    // The price level it was answered at: a far other price is asked about again.
    expect([...port.getSnapshot().decisions.values()][0]!.centsPerKg).toBeGreaterThan(0);
    expect(await screen.findByText('1 question left')).toBeTruthy();
    expect(text()).not.toContain(title);
    await new Promise((done) => setTimeout(done, 600));
    await user.click(screen.getByRole('button', { name: 'Not this product' }));
    expect(
      answers(port)
        .map((a) => a[1])
        .sort(),
    ).toEqual(['is', 'never']);
    expect(await screen.findByText('No offer is waiting for an answer.')).toBeTruthy();
    expect(questions(port)).toEqual([]);
  });

  it('puts one off without remembering anything, and takes another food typed', async () => {
    const port = await withOffers();
    const user = open(port);
    await user.click(screen.getByRole('button', { name: 'Later' }));
    expect(screen.getByText('1 question left')).toBeTruthy();
    expect(answers(port)).toEqual([]);
    await new Promise((done) => setTimeout(done, 600));
    await user.click(screen.getByRole('button', { name: 'Something else' }));
    await user.type(screen.getByRole('textbox', { name: 'Name of the food' }), 'leek');
    await user.click(await screen.findByRole('button', { name: /^Leek/ }));
    expect([...port.getSnapshot().decisions.values()].map((d) => d.verdict)).toEqual(['is']);
    expect(await screen.findByText('No offer is waiting for an answer.')).toBeTruthy();
    // The one put off comes again on the next visit.
    expect(questions(port)).toHaveLength(1);
  });

  it('asks first about what the planned week needs', async () => {
    const s = (await withOffers()).getSnapshot();
    const foodOf = (all: typeof s) =>
      openQuestions(all, TODAY).map((q) => (q.offerId === 'q1' ? 'carrot' : 'oats'));
    const row = (ingredientId: string) => ({
      ...s.list[0]!,
      list: 'week' as const,
      ingredientId,
      neededGrams: 5000,
      checked: false,
      finished: null,
    });
    expect(foodOf({ ...s, list: [row('carrot')] })[0]).toBe('carrot');
    expect(foodOf({ ...s, list: [row('rolled-oats')] })[0]).toBe('oats');
    // Bought already: it counts no more than food that no week needs.
    expect(foodOf({ ...s, list: [{ ...row('rolled-oats'), checked: true }] })).toEqual(
      foodOf({ ...s, list: [] }),
    );
  });

  it('asks five in one go, and more only when asked for', async () => {
    const titles = ['Wunderland', 'Zauber', 'Traum', 'Insel', 'Wolke', 'Quelle'];
    const port = await withOffers(
      titles.map((word, n) => offer('aldi', `m${n}`, `Möhren ${word}`, 49, 1000)),
    );
    expect(questions(port)).toHaveLength(6);
    const user = open(port);
    for (let left = 5; left > 0; left--) {
      expect(text()).toContain(left === 1 ? '1 question left' : `${left} questions left`);
      await user.click(screen.getByRole('button', { name: 'Later' }));
      await new Promise((done) => setTimeout(done, 600));
    }
    expect(text()).not.toContain('No offer is waiting');
    await user.click(screen.getByRole('button', { name: 'Next questions' }));
    expect(screen.getByText('1 question left')).toBeTruthy();
  });

  it('leads there from the Offers page while there are any', async () => {
    const port = await withOffers();
    open(port, '/offers');
    const link = screen.getByRole('link', { name: /2 offers the app is not sure of/ });
    expect(link.getAttribute('href')).toBe('/offers/questions');
    cleanup();
    open(await withOffers([OFFERS[2]!]), '/offers');
    expect(screen.queryByRole('link', { name: /not sure of/ })).toBeNull();
  });
});
