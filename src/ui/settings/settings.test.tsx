// privacy: sample-data. Robin and Kim and all their numbers are invented.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setLang } from '../../i18n/lang.ts';
import { hideBar, showBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { PortProvider } from '../port.ts';
import slot from '../slot.tsx';
import { forgetHere } from './leave.ts';
import startDe from '../start/messages.de.ts';
import startEn from '../start/messages.ts';
import de from './messages.de.ts';
import en from './messages.ts';
import { nextShoppingDay } from './ShoppingForm.tsx';

beforeEach(() => localStorage.clear());
afterEach(async () => {
  cleanup();
  hideBar();
  vi.restoreAllMocks();
  await setLang('en');
});

function show(port: FakePort, path: string) {
  const router = createMemoryRouter(slot.routes, { initialEntries: [`/settings${path}`] });
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return router;
}
const text = () => document.body.textContent!.replace(/[\u2066-\u2069]/g, '').replaceAll('\u00a0', ' ');
/** Pages change a moment after the tap. */
const onPage = (name: string) =>
  waitFor(() => expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(name));
const press = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }));
const retype = async (label: string | RegExp, value: string) => {
  await userEvent.clear(screen.getByLabelText(label));
  if (value) await userEvent.type(screen.getByLabelText(label), value);
};
const person = (port: FakePort, id = 'person-a') => port.getSnapshot().people.find((p) => p.id === id)!;
const settings = (port: FakePort) => port.getSnapshot().settings;
const potNames = (port: FakePort) => port.getSnapshot().pots.map((p) => p.name);
const word = ['any', 'word'].join('-');

describe('one person', () => {
  it('changes only the target, and changes this week only when asked', async () => {
    const port = createFakePort();
    const router = show(port, '/person/person-a/target');
    await retype('Calories a day', '2100');
    await press('Save');
    const last = port.changes.at(-1) as { kind: string; patch: object };
    expect(last.kind).toBe('savePerson');
    expect(last.patch).toEqual({ dailyKcal: 2100 });
    await onPage('Robin');
    expect(router.state.location.pathname).toBe('/settings/person/person-a');
    const plans = port.getSnapshot().plans;
    await press('Update this week?');
    const sheet = screen.getByRole('dialog');
    expect(port.getSnapshot().plans).toEqual(plans);
    await userEvent.click(within(sheet).getByRole('button', { name: 'Close' }));
    expect(person(port).dailyKcal).toBe(2100);
  });

  it('does not offer this week without a plan, and takes a change back', async () => {
    const port = createFakePort('noPlan');
    show(port, '/person/person-a/target');
    const before = person(port).dailyKcal;
    await retype('Calories a day', '2100');
    await press('Save');
    await onPage('Robin');
    expect(screen.queryByRole('button', { name: 'Update this week?' })).toBeNull();
    await press('Undo');
    expect(person(port).dailyKcal).toBe(before);
  });

  it('gives dinner what the other meals leave', async () => {
    const port = createFakePort();
    show(port, '/person/person-a/shares');
    const meal = (name: string) => within(screen.getByRole('group', { name }));
    await userEvent.click(meal('Snack').getByRole('button', { name: /^More/ }));
    await userEvent.click(meal('Snack').getByRole('button', { name: /^More/ }));
    await userEvent.click(meal('Breakfast').getByRole('button', { name: /^Less/ }));
    await press('Save');
    expect(person(port).slotShares).toEqual({ breakfast: 0.2, lunch: 0.35, snack: 0.1, dinner: 0.35 });
  });

  it('keeps extras below half of the target, by the limit of the logic', async () => {
    const port = createFakePort();
    show(port, '/person/person-a/extras');
    await retype('Calories to keep free a day', '1150');
    await press('Save');
    expect(text()).toContain('must be less than half');
    expect(person(port).bufferKcal).toBe(150);
    await retype('Calories to keep free a day', '250');
    expect(text()).toContain('Planned meals then aim at 2,050 kcal a day.');
    await press('Save');
    expect(person(port).bufferKcal).toBe(250);
  });

  it('refuses an empty name', async () => {
    const port = createFakePort();
    show(port, '/person/person-b/name');
    await retype('Name', '');
    await press('Save');
    expect(port.changes).toEqual([]);
    await retype('Name', 'Kimmy');
    await press('Save');
    expect(port.changes.at(-1)).toMatchObject({ kind: 'saveProfile', patch: { displayName: 'Kimmy' } });
  });

  it('sets a breakfast for every day among the dishes that fit, and stops it', async () => {
    const port = createFakePort();
    await port.dispatch({ opId: 'x', kind: 'setLabel', personId: 'person-a', label: 'egg', on: true });
    show(port, '/person/person-a/usual');
    await press(/^Breakfast/);
    const dish = screen.getByLabelText('Every day');
    expect(within(dish).queryByRole('option', { name: /egg/i })).toBeNull();
    const first = within(dish).getAllByRole<HTMLOptionElement>('option')[1]!.value;
    await userEvent.selectOptions(dish, first);
    await press('Save');
    expect(person(port).usual).toEqual({ breakfast: { recipeId: first, servings: 1 } });
    await press(/^Breakfast/);
    await userEvent.selectOptions(screen.getByLabelText('Every day'), '');
    await press('Save');
    expect(person(port).usual).toEqual({});
  });

  it('plans a hidden dish again', async () => {
    const port = createFakePort();
    const patch = { excludedRecipes: ['ash', 'lentil-soup'] };
    await port.dispatch({ opId: 'x', kind: 'savePerson', id: 'person-a', patch });
    show(port, '/person/person-a/hidden');
    await userEvent.click(screen.getAllByRole('button', { name: /^Plan .* again$/ })[0]!);
    expect(person(port).excludedRecipes).toHaveLength(1);
  });

  it('switches the language of the phone and of the own profile only', async () => {
    const port = createFakePort();
    show(port, '/person/person-b');
    expect(screen.queryByRole('radio', { name: 'Deutsch' })).toBeNull();
    cleanup();
    show(port, '/person/person-a');
    const language = (id: string) => port.getSnapshot().profiles.find((p) => p.personId === id)!.language;
    const other = language('person-b');
    await userEvent.click(screen.getByRole('radio', { name: 'Deutsch' }));
    await waitFor(() => expect(localStorage.getItem('cave_shopping:lang')).toBe('de'));
    expect(language('person-a')).toBe('de');
    expect(language('person-b')).toBe(other);
  });

  it('says so when a rule could not be stored, and does not show it as set', async () => {
    const port = createFakePort();
    show(port, '/person/person-a/rules');
    vi.spyOn(port, 'dispatch').mockRejectedValue(new Error('full'));
    await userEvent.click(screen.getByRole('checkbox', { name: /^Nuts/ }));
    expect(screen.getByRole('alert').textContent).toContain('not saved');
    expect(screen.getByRole<HTMLInputElement>('checkbox', { name: /^Nuts/ }).checked).toBe(false);
  });
});

describe('a number that is none', () => {
  it.each([
    ['/person/person-a/target', 'Calories a day', '2300,5'],
    ['/person/person-a/target', 'Calories a day', '8o'],
    ['/person/person-a/target', 'At least this much protein a day', '8o'],
    ['/person/person-a/target', 'At least this much protein a day', '1.500'],
    ['/person/person-a/extras', 'Calories to keep free a day', '3oo'],
    ['/household/freezer', 'Or exactly', '8o'],
  ])('is said and not saved: %s, %s, %s', async (path, label, typed) => {
    const port = createFakePort();
    show(port, path);
    await retype(label, typed);
    await press('Save');
    expect(port.changes).toEqual([]);
    expect(text()).toMatch(/Please enter a number\.|Which do you mean\?/);
    expect(screen.getByLabelText<HTMLInputElement>(label).value).toBe(typed);
  });

  it('is a decimal comma in the protein', async () => {
    const port = createFakePort();
    show(port, '/person/person-a/target');
    await retype('At least this much protein a day', '80,5');
    await press('Save');
    expect(person(port).proteinMinG).toBe(80.5);
  });

  it('names the calories, not the extras, when they are far too few', async () => {
    const port = createFakePort();
    await port.dispatch({ opId: 'x', kind: 'savePerson', id: 'person-a', patch: { bufferKcal: 0 } });
    show(port, '/person/person-a/target');
    await retype('Calories a day', '50');
    await press('Save');
    expect(text()).toContain('The app cannot plan a day with this number.');
    expect(text()).not.toContain('extras (');
    expect(port.changes).toHaveLength(1);
  });
});

describe('the household', () => {
  it('adds, corrects and removes a pot', async () => {
    const port = createFakePort('noPlan');
    show(port, '/household/pots');
    await press('Add a pot');
    await press('Save');
    expect(text()).toContain('Please enter what the empty pot weighs.');
    await userEvent.type(screen.getByLabelText('Name'), 'Blue pot');
    await userEvent.type(screen.getByLabelText('Weight when empty'), '900');
    await press('Save');
    const blue = () => port.getSnapshot().pots.find((p) => p.name === 'Blue pot');
    expect(blue()?.emptyGrams).toBe(900);
    await press(/^Blue pot/);
    await retype('Weight when empty', '950');
    await press('Save');
    expect(blue()?.emptyGrams).toBe(950);
    await press(/^Blue pot/);
    await press('Remove this pot');
    expect(potNames(port)).not.toContain('Blue pot');
    await press('Undo');
    expect(potNames(port)).toContain('Blue pot');
  });

  it.each([
    ['None', '', 0],
    ['Normal', '', 3000],
    [null, '500', 500],
    [null, '0', 0],
  ])('stores the freezer space %s %s', async (size, typed, grams) => {
    const port = createFakePort();
    show(port, '/household/freezer');
    if (size) await userEvent.click(screen.getByRole('radio', { name: size }));
    else await retype('Or exactly', typed);
    await press('Save');
    expect(settings(port).freezerGrams).toBe(grams);
  });

  it('asks for an amount when the field is emptied', async () => {
    const port = createFakePort();
    show(port, '/household/freezer');
    await retype('Or exactly', '');
    await press('Save');
    expect(text()).toContain('Please enter an amount; 0 is fine.');
    expect(port.changes).toEqual([]);
  });

  it('limits the cooking time of one weekday and lifts it again', async () => {
    const port = createFakePort();
    show(port, '/household/times');
    await userEvent.selectOptions(screen.getByLabelText('Friday'), '30');
    expect(settings(port).timeLimits).toEqual({ 5: 30 });
    await userEvent.selectOptions(screen.getByLabelText('Monday'), '45');
    await userEvent.selectOptions(screen.getByLabelText('Friday'), 'no limit');
    expect(settings(port).timeLimits).toEqual({ 1: 45 });
  });

  it('names the next shopping day, earlier before a holiday', () => {
    expect(nextShoppingDay('2027-01-06', 6, null)).toMatchObject({ day: '2027-01-09' });
    // 6 January is a holiday in Bavaria, not in Hamburg.
    expect(nextShoppingDay('2027-01-04', 3, 'BY')).toMatchObject({ day: '2027-01-05' });
    expect(nextShoppingDay('2027-01-04', 3, 'HH')).toMatchObject({ day: '2027-01-06' });
  });
});

describe('data and account', () => {
  it('changes the password through the port', async () => {
    const port = createFakePort();
    const change = vi.spyOn(port, 'changePassword');
    show(port, '/account/password');
    await press('Change password');
    expect(change).not.toHaveBeenCalled();
    await userEvent.type(screen.getByLabelText('Password until now'), word);
    await userEvent.type(screen.getByLabelText('New password'), `${word}-longer`);
    port.replies.changePassword = 'wrong';
    await press('Change password');
    expect(text()).toContain('This password is not right.');
    port.replies.changePassword = 'ok';
    await press('Change password');
    expect(change).toHaveBeenLastCalledWith(word, `${word}-longer`);
    expect(text()).toContain('Your password was changed.');
  });

  it('says how long a new password must be, before and instead of sending it', async () => {
    const port = createFakePort();
    const change = vi.spyOn(port, 'changePassword');
    show(port, '/account/password');
    expect(text()).toContain('At least 12 characters.');
    await userEvent.type(screen.getByLabelText('Password until now'), word);
    const field = screen.getByLabelText('New password');
    // Counted as the server does: one sign, though JavaScript counts two.
    await userEvent.type(field, '🥕'.repeat(11));
    await press('Change password');
    expect(text()).toContain('The new password needs at least 12 characters.');
    await userEvent.clear(field);
    await userEvent.type(field, 'x'.repeat(201));
    expect(text()).toContain('at most 200');
    expect(change).not.toHaveBeenCalled();
    await userEvent.type(field, '{Backspace}');
    await press('Change password');
    expect(change).toHaveBeenCalledTimes(1);
  });

  it('counts down a pause and lets go on afterwards', async () => {
    const port = createFakePort();
    port.replies.changePassword = { waitSeconds: 1 };
    show(port, '/account/password');
    await userEvent.type(screen.getByLabelText('Password until now'), word);
    await userEvent.type(screen.getByLabelText('New password'), `${word}-long`);
    await press('Change password');
    const button = () => screen.getByRole<HTMLButtonElement>('button', { name: 'Change password' });
    expect(button().disabled).toBe(true);
    await waitFor(() => expect(button().disabled).toBe(false), { timeout: 3000 });
  });

  const leftovers = () => {
    localStorage.setItem('cave.cooking.plan-1-6-dinner', '{"recipeId":"ash","done":[0]}');
    localStorage.setItem('cave_shopping:start', '["foods"]');
    localStorage.setItem('cave_shopping:config', '{"format":1,"release":"1"}');
    localStorage.setItem('cave_shopping:lang', 'en');
    showBar({ message: 'Saved.', undo: 'x' });
  };
  const kept = () => Object.keys(localStorage).filter((key) => key !== 'cave_shopping:lang');

  it('never loses unsent changes to an impatient second tap', async () => {
    const port = createFakePort('offline');
    let reply: (r: 'unsent') => void = () => {};
    const real = port.signOut;
    const signOut = vi
      .spyOn(port, 'signOut')
      .mockImplementationOnce(() => new Promise((resolve) => (reply = resolve)));
    show(port, '/account/sign-out');
    leftovers();
    await press('Sign out');
    expect(text()).toContain('Checking whether everything has been sent');
    await press('Sign out');
    expect(signOut).toHaveBeenCalledTimes(1);
    const under = screen.getByRole('button', { name: 'Sign out' }).parentElement!;
    await act(async () => reply('unsent'));
    // The question is a page of its own; what now stands in that place keeps everything.
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Really sign out?');
    expect(under.isConnected).toBe(false);
    const lose = screen.getByRole('button', { name: 'Sign out and erase this phone' });
    expect(lose.parentElement!.contains(screen.getByRole('link', { name: 'Stay signed in' }))).toBe(false);
    expect(text()).toContain('3 changes are only on this phone.');
    expect(port.getSnapshot().sync.account).toBe('in');
    expect(kept()).toHaveLength(3);
    signOut.mockImplementation(real);
    await userEvent.click(lose);
    expect(signOut).toHaveBeenLastCalledWith({ discardUnsent: true });
    await waitFor(() => expect(port.getSnapshot().sync.account).toBe('out'));
  });

  it('forgets by itself what the store does not hold, before any other page helps', () => {
    leftovers();
    forgetHere();
    expect(Object.keys(localStorage)).toEqual(['cave_shopping:lang']);
  });

  it('leaves nothing on this phone after signing out', async () => {
    const port = createFakePort();
    show(port, '/account/sign-out');
    leftovers();
    await press('Sign out');
    await onPage('Welcome');
    expect(kept()).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull();
  });

  it('says that the entries are still here when signing out or deleting breaks off', async () => {
    const port = createFakePort();
    vi.spyOn(port, 'signOut').mockRejectedValueOnce(new Error('held'));
    show(port, '/account/sign-out');
    leftovers();
    await press('Sign out');
    expect(screen.getByRole('alert').textContent).toContain('the entries are still on this phone');
    expect(text()).not.toContain('This needs the home server');
    expect(kept()).toHaveLength(3);
    await press('Sign out');
    await onPage('Welcome');
    cleanup();
    const other = createFakePort();
    vi.spyOn(other, 'deleteAll').mockRejectedValueOnce(new Error('held'));
    show(other, '/account/delete');
    await press('Go on to deleting');
    await onPage('Really delete everything?');
    await userEvent.type(screen.getByLabelText('Your own password'), ['any', 'word'].join('-'));
    await press('Delete all data now');
    expect(screen.getByRole('alert').textContent).toContain('the entries are still on this phone');
    expect(text()).toContain('On the server, everything may already be deleted.');
    expect(text()).not.toContain('This needs the home server');
  });

  it('shows no "Undo" beside deleting', async () => {
    showBar({ message: 'Saved.', undo: 'x' });
    show(createFakePort(), '/account/delete');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Undo' })).toBeNull());
  });

  it('deletes only after a second page and the own password', async () => {
    const port = createFakePort();
    const remove = vi.spyOn(port, 'deleteAll');
    show(port, '/account/delete');
    expect(text()).toContain('up to 124 days in the cloud');
    expect(screen.queryByRole('button', { name: 'Delete all data now' })).toBeNull();
    await press('Go on to deleting');
    await press('Delete all data now');
    expect(remove).not.toHaveBeenCalled();
    expect(text()).toContain('Please enter the password.');
    port.replies.deleteAll = 'offline';
    await userEvent.type(screen.getByLabelText('Your own password'), word);
    await press('Delete all data now');
    expect(text()).toContain('Nothing was changed.');
    expect(port.getSnapshot().people).toHaveLength(2);
    port.replies.deleteAll = 'ok';
    leftovers();
    await press('Delete all data now');
    await waitFor(() => expect(kept()).toEqual([]));
    expect(port.getSnapshot().people).toEqual([]);
  });

  it('says when no copy was saved, and asks again before deleting', async () => {
    const port = createFakePort();
    vi.spyOn(port, 'exportAll').mockRejectedValue(new Error('full'));
    show(port, '/account/delete');
    await press('Save a copy of all data');
    expect(screen.getByRole('alert').textContent).toBe('No copy was saved.');
    await press('Go on to deleting');
    await onPage('Delete all data');
    expect(screen.getByRole('heading', { name: 'Delete without a copy?' })).toBeTruthy();
    await press('Go on without a copy');
    await onPage('Really delete everything?');
  });

  it('counts a closed share sheet as no copy', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    const share = vi.fn(() => Promise.reject(new DOMException('closed', 'AbortError')));
    Object.assign(navigator, { canShare: () => true, share });
    show(createFakePort(), '/account/delete');
    await press('Save a copy of all data');
    expect(share).toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe('No copy was saved.');
    Object.assign(navigator, { canShare: undefined, share: undefined });
    vi.unstubAllGlobals();
  });

  it('shows the last sync, and saves a copy as a file', async () => {
    const port = createFakePort();
    show(port, '');
    expect(text()).toContain('Synced today, 13:10');
    const url = vi.fn(() => 'blob:x');
    Object.assign(URL, { createObjectURL: url, revokeObjectURL: () => {} });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    await press('Save a copy of all data');
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(url).toHaveBeenCalledTimes(1);
  });
});

it('has every text in German, with the same placeholders', () => {
  const marks = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();
  const german: Record<string, string> = { ...de, ...startDe };
  for (const [key, source] of Object.entries({ ...en, ...startEn })) {
    expect(marks(german[key] ?? ''), key).toEqual(marks(source));
    expect(german[key], key).toBeTruthy();
  }
});
