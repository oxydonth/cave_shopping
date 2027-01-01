// privacy: sample-data. Robin and Kim and all their numbers are invented.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { RULES } from '../foods/rules.ts';
import { LABELS } from '../model/logic.ts';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';
import { SEEN_MS, SLOW_MS } from './Joining.tsx';

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  hideBar();
});

function show(port: FakePort, path = '/start') {
  const router = createMemoryRouter(slot.routes, { initialEntries: [path] });
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return router;
}

const plain = (s: string) => s.replace(/[\u2066-\u2069]/g, '').replaceAll('\u00a0', ' ');
const text = () => plain(document.body.textContent!);
const title = () => plain(screen.getByRole('heading', { level: 1 }).textContent!);
/** Pages change a moment after the tap. */
const onPage = (name: string) => waitFor(() => expect(title()).toBe(name));
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const tick = (name: string | RegExp) => userEvent.click(screen.getByRole('checkbox', { name }));
const kcal = () => screen.getByLabelText('Calories a day');
const SHARES = { breakfast: 0.25, lunch: 0.3, dinner: 0.35, snack: 0.1 };
/** What the phone of the first start remembers at its end. */
const ALL_DONE = ['people', 'foods', 'pots', 'shopping', 'freezer', 'home'];
const word = ['any', 'word'].join('-');

async function signIn() {
  await userEvent.type(screen.getByLabelText('Name for signing in'), 'robin');
  await userEvent.type(screen.getByLabelText('Password'), word);
  await press('Sign in');
}
async function claim(name: string) {
  await userEvent.click(screen.getByRole('radio', { name }));
  await press(new RegExp(`^I am .*${name}`));
}
const person = (port: FakePort, id: string) => port.getSnapshot().people.find((p) => p.id === id)!;
const profile = (port: FakePort, id: string) => port.getSnapshot().profiles.find((p) => p.personId === id)!;

describe('the first start', () => {
  it('goes from signing in to a household that can build a week', async () => {
    const port = createFakePort('firstStart');
    const router = show(port);
    await signIn();
    await claim('Robin');
    await onPage('Robin, how much do you eat?');
    await userEvent.type(kcal(), '2300');
    await press('Next');
    await onPage('How much does Kim eat?');
    await userEvent.type(kcal(), '1900');
    await press('Next');
    await onPage('What must Robin not eat?');
    await tick(/^Nuts/);
    await press('Next');
    await onPage('What must Kim not eat?');
    await tick('None of these');
    await press('Next');
    await onPage('Foods you don’t like');
    await press('Next');
    await onPage('Your pots');
    await press('Later');
    await onPage('When do you shop?');
    await userEvent.selectOptions(screen.getByLabelText('Public holidays of'), 'BY');
    await press('Next');
    await onPage('How much room is in the freezer?');
    await press('Next');
    await onPage('What is at home?');
    await press('Later');
    await onPage('Ready');
    expect(text()).toContain('What must Robin not eat?Nuts');
    expect(text()).toContain('What must Kim not eat?none');
    expect(screen.getByRole('link', { name: 'To the first week' })).toBeTruthy();

    expect(person(port, 'person-a')).toMatchObject({ dailyKcal: 2300, excludedLabels: ['nuts'] });
    expect(person(port, 'person-b')).toMatchObject({ dailyKcal: 1900, excludedLabels: [] });
    expect(Object.values(person(port, 'person-a').slotShares).reduce((a, b) => a + b)).toBeCloseTo(1);
    expect(profile(port, 'person-a').rulesAnswered).toBe(true);
    expect(profile(port, 'person-b').rulesAnswered).toBe(true);
    expect(port.getSnapshot().settings).toMatchObject({
      holidayRegion: 'BY',
      shoppingWeekday: 6,
      freezerGrams: 1500,
    });
    expect(router.state.location.pathname).toBe('/start/ready');
  }, 20_000);

  it('asks for the two names first when nobody has typed them', async () => {
    const port = createFakePort('newHousehold');
    show(port);
    await signIn();
    expect(text()).toContain('Is another phone being set up?');
    await userEvent.type(screen.getByLabelText('First person'), 'Robin');
    await press('Next');
    expect(text()).toContain('Please enter a name.');
    await userEvent.type(screen.getByLabelText('Second person'), 'robin');
    await press('Next');
    expect(text()).toContain('Please use two different names.');
    await userEvent.clear(screen.getByLabelText('Second person'));
    await userEvent.type(screen.getByLabelText('Second person'), 'Kim');
    await press('Next');
    const names = port.getSnapshot().profiles.map((p) => p.displayName);
    expect(names.sort()).toEqual(['Kim', 'Robin']);
    await claim('Kim');
    await onPage('Kim, how much do you eat?');
  });

  it('never takes silence for "no allergies"', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await claim('Robin');
    cleanup();
    show(port, '/start/rules/person-a');
    await press('Next');
    expect(screen.getByRole('alert').textContent).toContain('None of these');
    expect(profile(port, 'person-a').rulesAnswered).toBe(false);
    await tick(/^Nuts/);
    expect(screen.queryByRole('checkbox', { name: 'None of these' })).toBeNull();
    // Taking the only rule away again is not "none" either.
    await tick(/^Nuts/);
    const none = screen.getByRole<HTMLInputElement>('checkbox', { name: 'None of these' });
    expect(none.checked).toBe(false);
    const before = title();
    await press('Next');
    expect(title()).toBe(before);
    expect(screen.getByRole('alert').textContent).toContain('None of these');
  });

  it('says what is missing instead of offering to build', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await claim('Robin');
    cleanup();
    show(port, '/start/ready');
    await onPage('Almost ready');
    expect(screen.queryByRole('link', { name: 'To the first week' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Answer now' }).getAttribute('href')).toBe(
      '/start/target/person-a',
    );
  });

  it('goes on where it stopped after a reload', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await claim('Robin');
    await userEvent.type(kcal(), '2300');
    await press('Next');
    cleanup();
    show(port);
    await onPage('How much does Kim eat?');
  });

  it('saves an unusually low target only by its own button, never by "Next"', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await onPage('I am…');
    await claim('Robin');
    await onPage('Robin, how much do you eat?');
    await press('Next');
    expect(text()).toContain('Please enter the calories for a day.');
    await userEvent.type(kcal(), '230');
    await userEvent.dblClick(screen.getByRole('button', { name: 'Next' }));
    await press('Next');
    await userEvent.type(kcal(), '{Enter}{Enter}');
    expect(text()).toContain('Less than 1,200 kcal a day is unusually little.');
    expect(title()).toBe('Robin, how much do you eat?');
    expect(person(port, 'person-a').dailyKcal).toBe(0);
    await press(/^Yes, plan with .*230/);
    await onPage('How much does Kim eat?');
    expect(person(port, 'person-a').dailyKcal).toBe(230);
  });

  it('keeps its page and what is typed when the other phone answers the same question', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await onPage('I am…');
    await claim('Robin');
    await onPage('Robin, how much do you eat?');
    await userEvent.type(kcal(), '21');
    await act(() =>
      port.remote({ opId: 'r', kind: 'savePerson', id: 'person-a', patch: { dailyKcal: 1900 } }),
    );
    expect(title()).toBe('Robin, how much do you eat?');
    expect((kcal() as HTMLInputElement).value).toBe('21');
  });

  it('forgets the cooking notes of whoever used the phone before', () => {
    localStorage.setItem('cave.cooking.x', '{}');
    show(createFakePort('firstStart'));
    expect(localStorage.getItem('cave.cooking.x')).toBeNull();
  });
});

describe('building a week', () => {
  const half = async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await onPage('I am…');
    await claim('Robin');
    await onPage('Robin, how much do you eat?');
    const target = (id: string) =>
      port.dispatch({ opId: id, kind: 'savePerson', id, patch: { dailyKcal: 2300, slotShares: SHARES } });
    const answer = (id: string) =>
      port.dispatch({ opId: `r-${id}`, kind: 'saveProfile', id, patch: { rulesAnswered: true } });
    await target('person-a');
    await target('person-b');
    await answer('person-a');
    cleanup();
    return { port, answer };
  };

  it('is not offered on the week page while one person has not answered, by any tab', async () => {
    const { port, answer } = await half();
    const build = vi.spyOn(port, 'build');
    show(port, '/week');
    for (const next of [false, true]) {
      if (next) await userEvent.click(screen.getByRole('radio', { name: 'Next week' }));
      expect(screen.queryByRole('button', { name: /^(Build|Plan)/ })).toBeNull();
      expect(text()).toContain('their allergies are answered');
      expect(screen.getByRole('link', { name: 'Answer now' }).getAttribute('href')).toBe(
        '/start/rules/person-b',
      );
    }
    expect(build).not.toHaveBeenCalled();
    await act(() => answer('person-b'));
    expect(screen.queryByRole('link', { name: 'Answer now' })).toBeNull();
    expect(screen.getAllByRole('button', { name: /^Build/ }).length).toBeGreaterThan(0);
  });

  it('is not possible again for a week that is there', async () => {
    const port = createFakePort();
    await port.dispatch({ opId: 'x', kind: 'saveProfile', id: 'person-b', patch: { rulesAnswered: false } });
    const build = vi.spyOn(port, 'build');
    show(port, '/week');
    await press('Plan this week again');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    const sheet = within(screen.getByRole('dialog', { name: 'Almost ready' }));
    expect(sheet.getByRole('link', { name: 'Answer now' })).toBeTruthy();
    expect(build).not.toHaveBeenCalled();
  });
});

describe('signing in', () => {
  it.each([
    ['wrong', 'Name or password is not right.'],
    ['otherPhone', 'This account belongs to the other phone.'],
    ['offline', 'This needs the home server'],
    [{ waitSeconds: 90 }, 'You can try again in 1:30 minutes.'],
  ] as const)('says %j', async (reply, sentence) => {
    const port = createFakePort('firstStart');
    port.replies.signIn = reply;
    show(port);
    await signIn();
    expect(text()).toContain(sentence);
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Sign in' }).disabled).toBe(
      typeof reply === 'object',
    );
    expect(port.getSnapshot().sync.account).toBe('out');
  });

  it.each([
    ['unreachable', true, 'The home server is not reachable.'],
    ['offline', true, 'The home server is not reachable.'],
    ['offline', false, 'No internet.'],
  ] as const)('says before anything is typed that the server is %s', async (server, connected, sentence) => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(connected);
    const port = createFakePort('firstStart');
    show(port);
    await onPage('Welcome');
    const note = () => screen.queryByText(/No internet|not reachable/);
    expect(note()).toBeNull();
    act(() => port.set({ sync: { server } }));
    expect(note()!.textContent).toContain(sentence);
    expect(note()!.getAttribute('role')).toBe('status');
    act(() => port.set({ sync: { server: 'ok' } }));
    expect(note()).toBeNull();
  });

  it('links a new phone only after a question', async () => {
    const port = createFakePort('firstStart');
    port.replies.signIn = 'confirmPhone';
    show(port);
    await signIn();
    expect(text()).toContain('It will be linked to the account robin.');
    await press('No, go back');
    expect(port.getSnapshot().sync.account).toBe('out');
    await press('Sign in');
    await press('Yes, this is my phone');
    await onPage('I am…');
  });

  it('asks again after a lapsed sign-in and then goes back to the week', async () => {
    const port = createFakePort('signInAgain');
    const router = show(port);
    await onPage('Please sign in again');
    await signIn();
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
  });
});

describe('the second phone', () => {
  it('is only asked who it belongs to', async () => {
    const port = createFakePort('secondPhone');
    const router = show(port);
    await claim('Kim');
    expect(port.getSnapshot().me).toBe('person-b');
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
    expect(port.changes.filter((c) => c.kind !== 'saveProfile')).toEqual([]);
  });

  it('waits for the first sync before it asks anything', async () => {
    const port = createFakePort('secondPhone');
    port.set({ sync: { lastSync: null, server: 'syncing' } });
    show(port);
    await onPage('One moment');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    act(() => port.set({ sync: { server: 'offline' } }));
    expect(text()).toContain('No internet.');
    act(() => port.set({ sync: { server: 'ok', lastSync: `${FAKE_TODAY}T12:00:00Z` } }));
    await onPage('I am…');
  });

  it('says after a while that no answer has come, offers to try again, and goes on by itself', async () => {
    vi.useFakeTimers();
    try {
      const port = createFakePort('secondPhone');
      // A try that has no answer: it never ends.
      const retry = vi.spyOn(port, 'retry').mockReturnValue(new Promise<void>(() => {}));
      const online = vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
      port.set({ sync: { lastSync: null, server: 'syncing' } });
      show(port);
      await act(() => vi.advanceTimersByTimeAsync(SLOW_MS - 500));
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
      await act(() => vi.advanceTimersByTimeAsync(1000));
      screen.getByText(/taking long to answer/);
      expect(text()).not.toMatch(/No internet|not reachable/);
      const button = screen.getByRole('button', { name: 'Try again' });
      const tap = () => fireEvent.click(button);
      tap();
      tap();
      expect(retry).toHaveBeenCalledOnce();
      // Nothing moves: the same button, now busy, under the same sentence.
      expect(screen.getByRole('button', { name: 'Try again' })).toBe(button);
      expect(button.getAttribute('aria-busy')).toBe('true');
      screen.getByText(/taking long to answer/);
      await act(() => vi.advanceTimersByTimeAsync(SLOW_MS));
      expect(button.getAttribute('aria-busy')).toBe('false');
      tap();
      expect(retry).toHaveBeenCalledTimes(2);
      // No connection at all is said differently, with the same way on, also while asking again.
      online.mockReturnValue(false);
      act(() => port.set({ sync: { server: 'offline' } }));
      act(() => port.set({ sync: { server: 'syncing' } }));
      expect(text()).toContain('No internet.');
      screen.getByRole('button', { name: 'Try again' });
      // It goes as soon as the connection is back, and the time starts over.
      act(() => void window.dispatchEvent(new Event('online')));
      expect(text()).not.toContain('No internet.');
      expect(screen.queryByText(/taking long to answer/)).toBeNull();
      act(() => port.set({ sync: { server: 'offline' } }));
      expect(text()).toContain('No internet.');
      // Where the phone says that it is connected and no event told so, it is the server.
      online.mockReturnValue(true);
      act(() => port.set({ sync: { server: 'syncing' } }));
      act(() => port.set({ sync: { server: 'offline' } }));
      expect(text()).toContain('The home server is not reachable.');
      expect(text()).not.toContain('No internet.');
      act(() => port.set({ sync: { server: 'ok', lastSync: `${FAKE_TODAY}T12:00:00Z` } }));
      await act(() => vi.advanceTimersByTimeAsync(100));
      expect(title()).toBe('I am…');
      expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stops looking busy as soon as the try has ended, but not before it was seen', async () => {
    vi.useFakeTimers();
    try {
      const port = createFakePort('secondPhone');
      const retry = vi.spyOn(port, 'retry').mockRejectedValue(new Error('no server'));
      port.set({ sync: { lastSync: null, server: 'unreachable' } });
      show(port);
      await act(() => vi.advanceTimersByTimeAsync(100));
      const button = screen.getByRole('button', { name: 'Try again' });
      fireEvent.click(button);
      await act(() => vi.advanceTimersByTimeAsync(SEEN_MS - 100));
      expect(button.getAttribute('aria-busy')).toBe('true');
      await act(() => vi.advanceTimersByTimeAsync(200));
      expect(button.getAttribute('aria-busy')).toBe('false');
      fireEvent.click(button);
      expect(retry).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['/week', '/week/swap', '/list', '/settings', '/status', '/cook/x', '/start/ready', '/start'])(
    'waits at %s while only a part has arrived, and then goes to the week',
    async (path) => {
      const port = createFakePort('noPlan');
      port.set({ sync: { lastSync: null, server: 'syncing' } });
      const router = show(port, path);
      await onPage('One moment');
      expect(text()).not.toMatch(/first week|Build/);
      act(() => port.set({ sync: { server: 'ok', lastSync: `${FAKE_TODAY}T12:00:00Z` } }));
      await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
    },
  );

  it('waits on after signing in again before everything had arrived', async () => {
    const port = createFakePort('week');
    port.set({ sync: { account: 'signInAgain', lastSync: null } });
    show(port, '/week');
    await onPage('Please sign in again');
  });

  it('goes to the week that is there after signing out and in again on the phone of the first start', async () => {
    localStorage.setItem('cave_shopping:start', JSON.stringify(ALL_DONE));
    const port = createFakePort('week');
    port.replies.signIn = 'ok';
    const router = show(port, '/settings');
    // Also if it was signed out in another tab, where no page of this one cleared up.
    await act(async () => void (await port.signOut({ discardUnsent: true })));
    await onPage('Welcome');
    expect(localStorage.getItem('cave_shopping:start')).toBeNull();
    // As the server sends it: first the people, the weeks last.
    const { signIn: enter } = port;
    vi.spyOn(port, 'signIn').mockImplementation(async (...given) => {
      const reply = await enter(...given);
      port.set({ sync: { lastSync: null, server: 'syncing' } });
      return reply;
    });
    await signIn();
    await onPage('One moment');
    expect(text()).not.toMatch(/first week|Ready/);
    act(() => port.set({ sync: { lastSync: `${FAKE_TODAY}T12:00:00Z`, server: 'ok' } }));
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
    expect(text()).not.toMatch(/first week|Build a week/);
  });

  it('goes to the week from an old address of the sign-in page', async () => {
    const router = show(createFakePort('week'), '/start/sign-in');
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
  });

  it('never speaks of a first week where there is one', async () => {
    localStorage.setItem('cave_shopping:start', JSON.stringify(ALL_DONE));
    const router = show(createFakePort('week'), '/start');
    await waitFor(() => expect(router.state.location.pathname).toBe('/week'));
    cleanup();
    show(createFakePort('week'), '/start/ready');
    await onPage('Ready');
    expect(text()).not.toContain('first week');
    expect(screen.getByRole('link', { name: 'To the week' })).toBeTruthy();
    cleanup();
    show(createFakePort('noPlan'), '/start/ready');
    await onPage('Ready');
    expect(text()).toContain('You can build your first week now.');
  });

  it('says what stops the first load, and still lets go of the phone', async () => {
    const port = createFakePort('secondPhone');
    port.set({ sync: { lastSync: null, server: 'storageFull' } });
    const router = show(port);
    await onPage('How things stand');
    expect(text()).toContain('This phone is full');
    // Asked again each minute: nothing blinks.
    act(() => port.set({ sync: { server: 'syncing' } }));
    expect(title()).toBe('How things stand');
    await userEvent.click(screen.getByRole('link', { name: 'Sign out' }));
    await onPage('Sign out');
    expect(router.state.location.pathname).toBe('/settings/account/sign-out');
  });

  it('opened early, changes no answer the other phone has given', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await claim('Kim');
    await onPage('Kim, how much do you eat?');
    act(() => {
      port.remote({ opId: 'r1', kind: 'savePerson', id: 'person-b', patch: { dailyKcal: 1900 } });
      port.remote({ opId: 'r2', kind: 'setLabel', personId: 'person-b', label: 'nuts', on: true });
      port.remote({ opId: 'r3', kind: 'saveProfile', id: 'person-b', patch: { rulesAnswered: true } });
    });
    cleanup();
    show(port);
    await onPage('How much does Robin eat?');
    await userEvent.type(kcal(), '2300');
    await press('Next');
    await onPage('What must Robin not eat?');
    expect(person(port, 'person-b')).toMatchObject({ dailyKcal: 1900, excludedLabels: ['nuts'] });
  });

  it('refuses a person who is taken, and says when the server is missing', async () => {
    const port = createFakePort('secondPhone');
    port.replies.claimPerson = false;
    show(port);
    await claim('Kim');
    expect(plain(screen.getByRole('alert').textContent!)).toContain('Another phone is already Kim’s');
    act(() => port.set({ sync: { server: 'unreachable' } }));
    await press(/^I am .*Kim/);
    expect(screen.getByRole('alert').textContent).toContain('This needs the home server');
    expect(port.getSnapshot().me).toBeNull();
  });
});

it('asks about every label there is, so that none is left out of a summary', () => {
  expect([...RULES].sort()).toEqual([...LABELS].sort());
});

describe('alcohol', () => {
  const start = async () => {
    const port = createFakePort('week');
    show(port, '/settings/person/person-b/rules');
    await tick(/^Alcohol/);
    return { port, sheet: within(screen.getByRole('dialog', { name: 'Avoid vinegar too?' })) };
  };

  it('offers vinegar and what contains it, nothing ticked, and stores the ticked ones in one step', async () => {
    const { port, sheet } = await start();
    const other = person(port, 'person-a');
    const boxes = sheet.getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes).toHaveLength(6);
    expect(boxes.every((b) => !b.checked)).toBe(true);
    await userEvent.click(sheet.getByRole('checkbox', { name: /Weinessig/ }));
    await userEvent.click(sheet.getByRole('button', { name: 'Avoid the ticked ones' }));
    expect(person(port, 'person-b')).toMatchObject({
      excludedLabels: ['alcohol'],
      avoids: [{ what: { ingredientId: 'wine-vinegar' }, when: 'always' }],
    });
    expect(person(port, 'person-a')).toEqual(other);
    await press('Undo');
    expect(person(port, 'person-b')).toMatchObject({ excludedLabels: [], avoids: [] });
  });

  it.each(['No, keep them', 'Close'])('is switched on also after "%s"', async (name) => {
    const { port, sheet } = await start();
    await userEvent.click(sheet.getByRole('button', { name }));
    expect(person(port, 'person-b')).toMatchObject({ excludedLabels: ['alcohol'], avoids: [] });
  });
});
