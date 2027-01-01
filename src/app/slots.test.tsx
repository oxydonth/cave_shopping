import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import { useContext, createContext, type ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { slots as e2eSlots } from './slots.e2e.ts';
import { slots } from './slots.ts';
import { FakeProvider } from '../ui/fake/index.tsx';
import { App } from './App.tsx';
import { SlotPanels, usePanels } from './SlotPanels.tsx';
import { SlotsContext } from './slot-context.ts';
import type { AppSlot, SlotId } from './slot-types.ts';

const Chain = createContext<string[]>([]);
const provider = (name: string) =>
  function Provider({ children }: { children: ReactNode }) {
    return <Chain value={[...useContext(Chain), name]}>{children}</Chain>;
  };

function FakeScreen() {
  const chain = useContext(Chain);
  return (
    <>
      <p>fake screen inside {chain.join(' > ')}</p>
      <SlotPanels place="WeekCard" props={{ weekStart: '2027-01-03' }} />
    </>
  );
}

const fake: AppSlot = {
  id: 'progress',
  routes: [{ path: 'fake', element: <FakeScreen /> }],
  nav: [
    { to: '/fake', labelKey: 'progress.budget', icon: null, order: 15, place: 'tab' },
    { to: '/fake', labelKey: 'progress.weight', icon: null, order: 1, place: 'more' },
  ],
  panels: {
    WeekCard: [
      { Component: ({ weekStart }) => <p>panel for {weekStart}</p> },
      { Component: () => <p>empty panel</p>, useHasContent: () => false },
      { Component: () => <p>full panel</p>, useHasContent: () => true },
    ],
  },
};
const real = slots.map((slot) => ({ ...slot, Provider: provider(slot.id) }));
const withFake = real.map((slot) => (slot.id === 'progress' ? { ...fake, Provider: slot.Provider } : slot));
/** The release's pages without its store, which needs a browser: those of `ui` show their titles. */
const storeless = slots.map((slot) =>
  slot.id === 'ui' ? { id: slot.id, routes: slot.routes!, nav: slot.nav! } : slot,
);

async function open(hash: string, registry: AppSlot[] = withFake) {
  location.hash = hash;
  await act(async () => void render(<App slots={registry} />));
}
afterEach(() => {
  cleanup();
  location.hash = '';
});

describe('slots', () => {
  it('are registered in the order of the plan', () => {
    const order: SlotId[] = [
      'sync',
      'ui',
      'offerEntry',
      'receipts',
      'offers',
      'stock',
      'ownRecipes',
      'progress',
      'barcode',
    ];
    expect(slots.map((slot) => slot.id)).toEqual(order);
  });

  it('render a route with its panels, omitting one without content', async () => {
    await open('#/fake');
    expect(screen.getByText('panel for 2027-01-03')).toBeTruthy();
    expect(screen.getByText('full panel')).toBeTruthy();
    expect(screen.queryByText('empty panel')).toBeNull();
  });

  it('nest the Providers around all routes: sync, ui, then the rest', async () => {
    await open('#/fake');
    expect(screen.getByText(/fake screen inside/).textContent).toBe(
      `fake screen inside ${slots.map((slot) => slot.id).join(' > ')}`,
    );
  });

  it('gives usePanels one element per panel with content', () => {
    const { result } = renderHook(() => usePanels('WeekCard', { weekStart: '2027-01-03' }), {
      wrapper: ({ children }) => <SlotsContext value={withFake}>{children}</SlotsContext>,
    });
    expect(result.current).toHaveLength(2);
  });

  it('show tabs in order, then "More" with its entries', async () => {
    await open('#/more');
    const bar = screen.getByRole('navigation');
    expect([...bar.querySelectorAll('a')].map((a) => a.textContent)).toEqual([
      'Week',
      'Budget',
      'List',
      'Stock',
      'Offers',
      'More',
    ]);
    const entries = screen.getByRole('list').querySelectorAll('a');
    expect([...entries].map((a) => [a.textContent, a.getAttribute('href')])).toEqual([
      ['Weight', '#/fake'],
      ['Settings', '#/settings'],
      ['How things stand', '#/status'],
    ]);
  });

  it('send an unknown route to the week', async () => {
    await open('#/no-such-page');
    expect(location.hash).toBe('#/week');
    expect(screen.getByRole('heading').textContent).toBe('Week');
  });

  it.each(['account', 'offers/trial', 'stock/enter/fridge', 'progress/budget', 'offer-entry', 'own-recipes'])(
    'have a page at %s',
    async (route) => {
      await open(`#/${route}`, storeless);
      expect(location.hash).toBe(`#/${route}`);
      expect(screen.getByRole('heading')).toBeTruthy();
    },
  );

  it('show an error page for a route that fails, and mark the app ready', async () => {
    const Broken = () => {
      throw new Error('planted');
    };
    const broken = storeless.map((slot) =>
      slot.id === 'ui' ? { ...slot, routes: [{ path: 'week', element: <Broken /> }] } : slot,
    );
    const { error } = console;
    console.error = () => {};
    try {
      await open('#/week', broken);
    } finally {
      console.error = error;
    }
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(document.documentElement.dataset.appReady).toBe('');
    expect([document.documentElement.lang, document.documentElement.dir]).toEqual(['en', 'ltr']);
  });

  it('have the real port in the release registry, and the fake one, with no sync, in the e2e one', () => {
    const of = (id: SlotId) => e2eSlots.find((slot) => slot.id === id)!;
    const released = slots.find((slot) => slot.id === 'ui')!.Provider;
    expect(released?.name).toBe('RealProvider');
    expect(of('ui').Provider).toBe(FakeProvider);
    expect(of('sync').Provider).toBeUndefined();
    expect(e2eSlots.map((slot) => slot.id)).toEqual(slots.map((slot) => slot.id));
  });
});
