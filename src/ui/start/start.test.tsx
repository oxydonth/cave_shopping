// privacy: sample-data. Robin and Kim and all their numbers are invented.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { RULES } from '../foods/rules.ts';
import { LABELS } from '../model/logic.ts';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';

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

  it('must have a target, tells once that it is low, and then goes on', async () => {
    const port = createFakePort('firstStart');
    show(port);
    await signIn();
    await claim('Robin');
    await press('Next');
    expect(text()).toContain('Please enter the calories for a day.');
    await userEvent.type(kcal(), '1100');
    await press('Next');
    expect(text()).toContain('Less than 1,200 kcal a day is unusually little.');
    expect(person(port, 'person-a').dailyKcal).toBe(0);
    await press('Next');
    expect(person(port, 'person-a').dailyKcal).toBe(1100);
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
    act(() => port.set({ sync: { server: 'offline' } }));
    expect(text()).toContain('No internet.');
    act(() => port.set({ sync: { server: 'ok', lastSync: `${FAKE_TODAY}T12:00:00Z` } }));
    await onPage('I am…');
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
