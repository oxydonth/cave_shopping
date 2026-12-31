// privacy: sample-data. Robin and Kim and all their numbers are invented.
// The states of WP-6, section 4: which one is named, what each says and what helps.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { updateNow } from '../../app/UpdateBanner.tsx';
import { setLang } from '../../i18n/lang.ts';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { NOTICE_CODES, type Scenario } from '../fake/scenarios.ts';
import { planAt } from '../model/plans.ts';
import { PortProvider, type SyncState } from '../port.ts';
import { saveFile } from '../settings/saveFile.ts';
import slot from '../slot.tsx';
import { ORDER, statesOf } from './states.ts';

vi.mock('../../app/UpdateBanner.tsx', () => ({ updateNow: vi.fn(() => Promise.resolve('reload')) }));
vi.mock('../settings/saveFile.ts', () => ({ saveFile: vi.fn(() => Promise.resolve(true)) }));

const WORD = ['any', 'word'].join('-');

const clock = performance.now.bind(performance);
let skew = 0;
/** Somebody who has read the page: the guard against double taps is over. */
const click = (on: Element) => {
  skew += 600;
  return userEvent.click(on);
};
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(performance, 'now').mockImplementation(() => clock() + skew);
});
afterEach(() => {
  cleanup();
  act(hideBar);
  act(() => setLang('en'));
  vi.clearAllMocks();
});

function open(scenario: Scenario, path: string, port: FakePort = createFakePort(scenario)) {
  const router = createMemoryRouter(slot.routes, { initialEntries: [path] });
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return { port, router };
}
const plain = (s: string | null | undefined) =>
  (s ?? '').replace(/[\u2066-\u2069]/g, '').replace(/[\u00a0\u202f]/g, ' ');
const text = () => plain(document.body.textContent);
const press = (name: string | RegExp) => click(screen.getByRole('button', { name }));
const title = () => screen.getByRole('heading', { level: 1 }).textContent;
const cards = () => screen.getAllByRole('heading', { level: 2 }).map((h) => plain(h.textContent));
const card = (name: string) =>
  within(
    screen
      .getAllByRole('heading')
      .find((h) => plain(h.textContent) === name)!
      .closest('section')!,
  );
const line = () => document.querySelector('a[href*="/status"]');

describe('which state is named', () => {
  const sync = (patch: Partial<SyncState>) => ({
    sync: { ...createFakePort().getSnapshot().sync, ...patch },
  });

  it('is none while all is well or being sent', () => {
    expect(statesOf(sync({ server: 'ok' }))).toEqual([]);
    expect(statesOf(sync({ server: 'syncing', unsent: 2 }))).toEqual([]);
  });

  it('is what loses entries first, then what stops the exchange, then news, then the connection', () => {
    const all: Partial<SyncState> = {
      account: 'signInAgain',
      wrongPerson: true,
      rejected: 1,
      overruled: ['x'],
      planConflicts: [{ weekStart: '2027-01-02', planIds: ['a', 'b'] }],
    };
    const first = (server: SyncState['server']) => statesOf(sync({ ...all, server }))[0];
    expect(first('storageFull')).toBe('storageFull');
    expect(first('upgrade')).toBe('upgrade');
    expect(first('reset')).toBe('reset');
    // Its answer needs the sign-in.
    expect(first('wipeUnknown')).toBe('signIn');
    expect(first('full')).toBe('signIn');
    expect(first('offline')).toBe('signIn');
    expect(statesOf(sync({ server: 'offline', rejected: 1 }))).toEqual(['offline', 'rejected']);
    expect(statesOf(sync({ server: 'offline', overruled: ['x'] }))).toEqual(['overruled', 'offline']);
    expect(statesOf(sync({ server: 'offline', overruled: ['x'] }), new Set(['x']))).toEqual(['offline']);
  });

  it.each([
    ['storageFull', 'This phone is full'],
    ['upgrade', 'Please update the app'],
    ['reset', 'All data of the household was deleted'],
    ['noHousehold', 'Please sign in again'],
    ['signInAgain', 'Please sign in again'],
    ['wipeUnknown', 'Keep the data deleted?'],
    ['wrongPerson', 'The server takes you for someone else'],
    ['full', 'The server is full · 3 changes waiting'],
    ['overruled', 'A change was not used'],
    ['rejected', 'The server did not take 1 change'],
    ['manyStates', 'The server takes you for someone else'],
  ] as const)('%s: one line on week, list and settings, leading to the page', async (scenario, says) => {
    for (const from of ['week', 'list', 'settings']) {
      const { router } = open(scenario, `/${from}`);
      expect(document.querySelectorAll('a[href*="/status"]')).toHaveLength(1);
      expect(plain(line()!.textContent)).toBe(says);
      await click(line()!);
      expect(title()).toBe('How things stand');
      await click(screen.getByRole('link', { name: 'Back' }));
      expect(router.state.location.pathname).toBe(`/${from}`);
      cleanup();
    }
  });

  it.each(ORDER.filter((id) => !['signIn', 'twoPlans', 'listOutOfDate'].includes(id)))(
    '%s stops neither shopping nor cooking',
    async (scenario) => {
      const { port } = open(scenario as Scenario, '/list');
      await click(screen.getAllByRole('checkbox')[0]!);
      expect(port.changes.map((c) => c.kind)).toEqual(['checkItem']);
      cleanup();
      const batch = port.getSnapshot().plans[0]!.batches.find((b) => !b.cooked)!;
      open(scenario as Scenario, `/cook/${batch.id}`, port);
      expect(text()).not.toContain('This dish is not there');
      expect(screen.getAllByRole('button').length).toBeGreaterThan(3);
      expect(title()).not.toBe('How things stand');
    },
  );
});

describe('the page', () => {
  it('says that all is well', () => {
    open('week', '/status');
    expect(text()).toContain('All is well.');
    expect(screen.getByRole('link', { name: 'Back' }).getAttribute('href')).toBe('/more');
  });

  it('does not say so while a meal of the week is open, and names the meal', async () => {
    const { router } = open('brokenPlan', '/status');
    expect(text()).not.toContain('All is well.');
    expect(cards()).toEqual(['Something in the week does not fit']);
    expect(text()).toContain('Wednesday dinner is open.');
    await click(screen.getByRole('link', { name: 'Go to the week' }));
    expect(router.state.location.pathname).toBe('/week');
  });

  it('says that all is well again once only days gone by are open', () => {
    const { port } = open('week', '/status');
    const id = port.getSnapshot().plans[0]!.id;
    act(() =>
      port.set({
        problems: { [id]: [{ code: 'missingMeal', severity: 'error', date: '2027-01-05', slot: 'lunch' }] },
      }),
    );
    expect(text()).toContain('All is well.');
  });

  it('keeps a state and an open question while the server is asked again', async () => {
    const { port } = open('reset', '/status');
    await press('Erase this phone');
    act(() => port.set({ sync: { server: 'syncing' } }));
    expect(text()).not.toContain('This is settled.');
    expect(screen.getByRole('button', { name: 'Erase now' })).toBeTruthy();
    act(() => port.set({ sync: { server: 'ok' } }));
    expect(text()).toContain('This is settled.');
  });

  it('explains every state that holds, the one named first', () => {
    open('manyStates', '/status');
    expect(cards()).toEqual([
      'The server takes you for someone else',
      'A change was not used',
      'Two plans for the week from 3 January',
      'Home server not reachable',
      'The server did not take 2 changes',
      'From the server at home',
    ]);
  });

  it('moves nothing when a state ends or another one comes', () => {
    const { port } = open('full', '/status');
    act(() => port.set({ sync: { server: 'offline', wrongPerson: true } }));
    // What ended keeps its place; what is new stands below.
    expect(text()).toMatch(/This is settled\..*The server takes you for someone else.*No internet/);
    expect(cards()).toEqual(['The server takes you for someone else', 'No internet']);
  });

  it('says it in German as well', () => {
    act(() => setLang('de'));
    open('storageFull', '/status');
    expect(title()).toBe('Stand der Dinge');
    expect(cards()).toEqual(['Dieses Handy ist voll']);
  });
});

describe('an app that is too old', () => {
  it('lets the new one in with "Update now", and keeps what waits', async () => {
    open('upgrade', '/status?from=week');
    expect(text()).toContain('3 changes are safe on this phone');
    await press('Update now');
    expect(updateNow).toHaveBeenCalledOnce();
  });

  it.each([
    ['none', 'There is no newer version yet.'],
    ['unreachable', 'could not be loaded now'],
  ] as const)('says what is so if there is nothing to let in: %s', async (reply, says) => {
    for (const scenario of ['upgrade', 'upgradeSignedOut'] as const) {
      vi.mocked(updateNow).mockResolvedValueOnce(reply);
      open(scenario, '/status');
      await press('Update now');
      expect(text()).toContain(says);
      expect(text()).toContain('Nothing is lost.');
      // It can be tried again.
      await press('Update now');
      expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Updating …' }).disabled).toBe(true);
      cleanup();
    }
  });

  it('says so before signing in too, where signing in would not help', async () => {
    open('upgradeSignedOut', '/week');
    expect(title()).toBe('Please update the app');
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
    await press('Update now');
    expect(updateNow).toHaveBeenCalledOnce();
  });
});

describe('all data was deleted', () => {
  it('offers both copies, and erases only after a second question', async () => {
    const { port } = open('reset', '/status');
    const signOut = vi.spyOn(port, 'signOut');
    const own = vi.spyOn(port, 'exportOwn');
    await press('Save a copy of all data');
    await press('Save a copy of my weight data');
    expect(saveFile).toHaveBeenCalledTimes(2);
    expect(own).toHaveBeenCalledOnce();
    await press('Erase this phone');
    expect(signOut).not.toHaveBeenCalled();
    await press('Not yet');
    await press('Erase this phone');
    localStorage.setItem('cave_shopping:config', '{}');
    await press('Erase now');
    expect(signOut).toHaveBeenCalledWith({ discardUnsent: true });
    await waitFor(() => expect(title()).toBe('Welcome'));
    expect(localStorage.getItem('cave_shopping:config')).toBeNull();
  });

  it('says so when erasing is refused', async () => {
    const { port } = open('reset', '/status');
    localStorage.setItem('cave_shopping:config', '{}');
    port.replies.signOut = 'offline';
    await press('Erase this phone');
    await press('Erase now');
    expect(screen.getByRole('alert').textContent).toContain('the entries are still on this phone');
    expect(title()).toBe('How things stand');
    expect(localStorage.getItem('cave_shopping:config')).toBe('{}');
  });

  it('says so when nothing could be erased', async () => {
    const { port } = open('reset', '/status');
    vi.spyOn(port, 'signOut').mockRejectedValue(new Error('held'));
    await press('Erase this phone');
    await press('Erase now');
    expect(screen.getByRole('alert').textContent).toContain('the entries are still on this phone');
    expect(title()).toBe('How things stand');
  });
});

describe('a server from a copy older than the deletion', () => {
  it.each([
    ['Keep it deleted', 'deleted', 'the old data stays deleted'],
    ['Bring it back', 'old', 'the old data comes back'],
  ] as const)('%s needs the password', async (name, keep, says) => {
    const { port } = open('wipeUnknown', '/status');
    const settle = vi.spyOn(port, 'settleWipe');
    const [one, two] = ['Keep it deleted', 'Bring it back'].map((n) =>
      screen.getByRole('button', { name: n }),
    );
    expect(one!.className).toBe(two!.className);
    await press(name);
    expect(settle).not.toHaveBeenCalled();
    expect(text()).toContain('Please enter');
    await userEvent.type(screen.getByLabelText('Your own password'), `${WORD}{Enter}`);
    expect(settle).not.toHaveBeenCalled();
    port.replies.settleWipe = 'wrong';
    await press(name);
    expect(screen.getByRole('alert')).toBeTruthy();
    port.replies.settleWipe = 'ok';
    await press(name);
    expect(settle).toHaveBeenLastCalledWith(WORD, keep);
    expect(text()).toContain(says);
  });
});

describe('a server that does not know the account', () => {
  it('leads to signing in and back, while the app stays usable', async () => {
    const { router } = open('noHousehold', '/status');
    expect(text()).toContain('whoever runs the server must check your account');
    await click(screen.getByRole('link', { name: 'Sign in' }));
    expect(title()).toBe('Please sign in again');
    await userEvent.type(screen.getByLabelText(/^Name/), 'robin');
    await userEvent.type(screen.getByLabelText('Password'), WORD);
    await press('Sign in');
    await waitFor(() => expect(router.state.location.pathname).not.toBe('/start/sign-in'));
    expect(screen.queryByRole('button', { name: 'Sign in' })).toBeNull();
  });
});

describe('news of single changes', () => {
  it('names the dish of an overruled change once, and again for the next one', async () => {
    const { port } = open('overruled', '/status');
    expect(text()).toMatch(/had already marked “.+” as cooked/);
    await press('Understood');
    expect(text()).toContain('This is settled.');
    cleanup();
    open('overruled', '/week', port);
    expect(line()).toBeNull();
    const [, second] = port.getSnapshot().plans[0]!.batches;
    act(() => port.set({ sync: { overruled: [...port.getSnapshot().sync.overruled, second!.id] } }));
    expect(line()!.textContent).toBe('A change was not used');
  });

  it('says that a refused change is still here, and who can correct "I am …"', async () => {
    const { port } = open('manyStates', '/status');
    const own = vi.spyOn(port, 'exportOwn');
    expect(text()).toContain('Everything is still on this phone, but the other phone does not see it.');
    expect(text()).toContain('On this phone you are Robin, but not on the server.');
    await press('Save a copy of my weight data');
    expect(own).toHaveBeenCalledOnce();
    vi.mocked(saveFile).mockResolvedValueOnce(false);
    await press('Save a copy of my weight data');
    expect(screen.getByRole('alert').textContent).toBe('No copy was saved.');
  });
});

describe('a state that ends while no page shows it', () => {
  it('is not shown again by the next round', () => {
    const { port, router } = open('full', '/week');
    expect(line()).toBeTruthy();
    act(() => void router.navigate('/cook/none'));
    expect(line()).toBeNull();
    act(() => port.set({ sync: { server: 'ok' } }));
    act(() => port.set({ sync: { server: 'syncing' } }));
    act(() => void router.navigate('/week'));
    expect(title()).toBe('Week');
    expect(line()).toBeNull();
  });

  it('is known on the week, also if the app was opened elsewhere', () => {
    const { port, router } = open('full', '/cook/none');
    act(() => port.set({ sync: { server: 'syncing' } }));
    act(() => void router.navigate('/week'));
    expect(line()).toBeTruthy();
  });

  it('is forgotten with the entries, whoever signs in next', async () => {
    const { port, router } = open('reset', '/status');
    await press('Erase this phone');
    await press('Erase now');
    await waitFor(() => expect(router.state.location.pathname).toBe('/start'));
    act(() => port.set({ sync: { account: 'in', server: 'syncing', lastSync: null } }));
    expect(title()).toBe('One moment');
    expect(text()).not.toContain('deleted');
  });
});

describe('notices of the server', () => {
  it.each(['/week', '/status'])('%s has one card for each, with its day', (path) => {
    open('notices', path);
    expect(cards().filter((c) => c === 'From the server at home')).toHaveLength(NOTICE_CODES.length);
    expect(text()).toContain('The USB stick has had no backup since 2 January.Please plug the stick in.');
    expect(text()).toContain('Did you delete something on purpose?');
    expect(text()).not.toContain('{date}');
  });

  it('stand below the days of the week', () => {
    open('notices', '/week');
    const days = [...document.querySelectorAll('[data-date]')];
    const first = screen.getAllByRole('heading', { name: 'From the server at home' })[0]!;
    expect(days.at(-1)!.compareDocumentPosition(first)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('says something about a code from a newer server too', () => {
    const { port } = open('week', '/status');
    act(() => port.set({ sync: { notices: [{ code: 'later', since: '2027-01-02T23:30:00Z' }] } }));
    // Shown by the day at home.
    expect(text()).toContain('The server has reported a problem since 3 January.');
  });
});

describe('two plans for one week', () => {
  it.each(['/week', '/status'])('%s shows both in a few words, and one tap decides', async (path) => {
    const { port } = open('twoPlans', path);
    const both = card('Two plans for the week from 3 January');
    expect(both.getAllByText(/^Dinners: /)).toHaveLength(2);
    expect(both.getAllByText(/^Shopping on /)).toHaveLength(2);
    expect(both.getAllByText('in use now')).toHaveLength(1);
    await press('Use this one · Plan 2');
    expect(planAt(port.getSnapshot(), FAKE_TODAY)!.id).toBe('plan-2');
    expect(await screen.findByText('Plan 2 is used.')).toBeTruthy();
    expect(port.getSnapshot().sync.planConflicts).toEqual([]);
  });

  it('is not named twice on the week, which has the card', () => {
    open('twoPlans', '/week');
    expect(line()).toBeNull();
  });

  it('is a line on the list, whose rows stay where they are', () => {
    open('twoPlans', '/list');
    expect(line()!.textContent).toBe('Two plans for one week');
    expect(screen.queryByRole('button', { name: /Use this one/ })).toBeNull();
  });
});
