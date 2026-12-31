// privacy: sample-data. Robin and Kim and all their numbers are invented.
// Every way to empty this phone, in every state of the server, account and person, with
// and without something unsent: what is said, both copies first, and a second question
// wherever this phone may hold the last one.
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hideBar } from '../base/index.ts';
import { createFakePort, FAKE_TODAY, type FakePort } from '../fake/index.tsx';
import { PortProvider, type SyncState } from '../port.ts';
import slot from '../slot.tsx';
import { saveFile } from './saveFile.ts';

vi.mock('./saveFile.ts', () => ({ saveFile: vi.fn(() => Promise.resolve(true)) }));

type Server = SyncState['server'];
/** What the server has of this household, from WP-5. A new state must be added here. */
const HAS: Record<Server, 'everything sent' | 'nothing' | 'old data' | 'unknown'> = {
  ok: 'everything sent',
  full: 'everything sent',
  restored: 'everything sent',
  reset: 'nothing',
  wipeUnknown: 'old data',
  syncing: 'unknown',
  offline: 'unknown',
  unreachable: 'unknown',
  storageFull: 'unknown',
  upgrade: 'unknown',
  noHousehold: 'unknown',
};
const SAYS = {
  'everything sent': 'The home server has everything else.',
  nothing: 'The home server has nothing any more',
  'old data': 'The home server has only old data',
  unknown: 'This phone cannot check now what the home server has.',
};
const SAFE = 'stays on the home server';
const WEIGHT = 'Your weight data may be only on this phone';
const COPIES = ['Save a copy of all data', 'Save a copy of my weight data'];

const LEFTOVERS = [
  ['nothing unsent', { unsent: 0, rejected: 0 }],
  ['unsent', { unsent: 3, rejected: 0 }],
  ['refused', { unsent: 1, rejected: 1 }],
] as const;
const CASES = (Object.keys(HAS) as Server[]).flatMap((server) =>
  (['in', 'signInAgain'] as const).flatMap((account) =>
    [false, true].flatMap((wrongPerson) =>
      LEFTOVERS.map(([name, counts]) => ({
        name: `${server}, ${account}, ${wrongPerson ? 'wrong person' : 'right person'}, ${name}`,
        sync: { server, account, wrongPerson, ...counts },
      })),
    ),
  ),
);

const clock = performance.now.bind(performance);
let skew = 0;
beforeEach(() => {
  localStorage.clear();
  vi.spyOn(performance, 'now').mockImplementation(() => clock() + skew);
});
afterEach(() => {
  cleanup();
  act(hideBar);
  vi.useRealTimers();
});
/** By its text: asking for roles takes long with so many cases. */
const button = (name: string) =>
  [...document.querySelectorAll('button')].find((b) => b.textContent === name) ?? null;
const press = async (name: string) => {
  skew += 600;
  await userEvent.click(button(name)!);
};
const text = () => (document.body.textContent ?? '').replace(/[\u2066-\u2069]/g, '');
const title = () => document.querySelector('h1')?.textContent;
const copies = () => COPIES.filter(button);

function open(path: string, sync: Partial<SyncState>): FakePort {
  const port = createFakePort();
  port.set({ sync });
  render(
    <PortProvider port={port} today={FAKE_TODAY}>
      <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [path] })} />
    </PortProvider>,
  );
  return port;
}

describe.each(CASES)('$name', ({ sync }) => {
  // After a sign-in that lapsed the server may be another one: a restored copy ends all.
  const known = HAS[sync.server];
  const has = sync.account === 'signInAgain' && known === 'everything sent' ? 'unknown' : known;
  const safe = has === 'everything sent' && !sync.wrongPerson && sync.unsent === 0;

  /** Exactly what is so, and nothing that is not. */
  const truth = () => {
    for (const [what, sentence] of Object.entries(SAYS))
      expect(text().includes(sentence), sentence).toBe(!safe && what === has);
    expect(text().includes(WEIGHT)).toBe(sync.wrongPerson);
    expect(/(\d) changes? (?:is|are) only on this phone\./.exec(text())?.[1]).toBe(
      sync.unsent > 0 ? String(sync.unsent) : undefined,
    );
  };

  it('sign out', async () => {
    if (sync.server === 'syncing') vi.useFakeTimers({ shouldAdvanceTime: true, toFake: ['setTimeout'] });
    const port = open('/settings/account/sign-out', sync);
    const signOut = vi.spyOn(port, 'signOut');
    truth();
    expect(text().includes(SAFE)).toBe(safe);
    expect(copies()).toEqual(safe ? [] : COPIES);
    await press('Sign out');
    // No answer in time.
    if (sync.server === 'syncing') await act(() => vi.advanceTimersByTimeAsync(10_000));
    if (safe) {
      await waitFor(() => expect(title()).toBe('Welcome'));
      return;
    }
    await waitFor(() => expect(title()).toBe('Really sign out?'));
    expect(port.getSnapshot().people).toHaveLength(2);
    // Whatever was tried so far must not lose anything.
    expect(signOut.mock.calls.every(([o]) => !o.discardUnsent && sync.unsent > 0)).toBe(true);
    truth();
    expect(text()).not.toContain(SAFE);
    expect(copies()).toEqual(COPIES);
    expect(text()).toContain('What is only on this phone and not saved as a copy is then gone.');
    for (const name of COPIES) await press(name);
    expect(text()).not.toContain('is then gone.');
    await press('Sign out and erase this phone');
    expect(signOut).toHaveBeenLastCalledWith({ discardUnsent: true });
    await waitFor(() => expect(port.getSnapshot().people).toEqual([]));
  });

  it('delete all', async () => {
    const port = open('/settings/account/delete', sync);
    const remove = vi.spyOn(port, 'deleteAll');
    if (has === 'nothing') {
      expect(text()).toContain('On the server, everything is already deleted.');
      await userEvent.click(screen.getByRole('link', { name: 'Erase this phone' }));
      expect(title()).toBe('How things stand');
      return;
    }
    if (sync.account === 'signInAgain' || sync.server === 'noHousehold') {
      // The server would refuse it.
      expect(text()).toContain('The server deletes only for someone who is signed in.');
      expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy();
      expect(button('Go on to deleting')).toBeNull();
      return;
    }
    truth();
    expect(text()).not.toContain(SAFE);
    expect(text()).toContain('The other phone keeps its copy until someone erases it there.');
    expect(copies()).toEqual(COPIES);
    await press('Go on to deleting');
    expect(title()).toBe('Really delete everything?');
    await press('Delete all data now');
    expect(remove).not.toHaveBeenCalled();
  });

  it('erase this phone', async () => {
    const port = open('/status', sync);
    const signOut = vi.spyOn(port, 'signOut');
    const erase = button('Erase this phone');
    // Only where nothing can be sent any more.
    expect(erase !== null).toBe(has === 'nothing');
    if (!erase) return;
    expect(text()).toContain('This phone still has its copy');
    expect(copies()).toEqual(COPIES);
    await press('Erase this phone');
    expect(signOut).not.toHaveBeenCalled();
    await press('Erase now');
    await waitFor(() => expect(port.getSnapshot().people).toEqual([]));
  });
});

describe('signing out', () => {
  it('goes by what is so when it is tapped, not when the page was opened', async () => {
    const port = open('/settings/account/sign-out', { server: 'ok' });
    act(() => port.set({ sync: { server: 'syncing' } }));
    // Nothing blinks while the server is asked.
    expect(text()).toContain(SAFE);
    await press('Sign out');
    expect(text()).toContain('Checking whether everything has been sent');
    act(() => port.set({ sync: { server: 'reset' } }));
    await waitFor(() => expect(title()).toBe('Really sign out?'));
    expect(text()).toContain(SAYS.nothing);
    expect(port.getSnapshot().people).toHaveLength(2);
  });

  it.each([
    ['upgrade', 'Better update the app first'],
    ['wipeUnknown', 'Better decide first'],
    ['noHousehold', 'Better sign in again first'],
    ['storageFull', 'Better make room on this phone first.'],
    ['reset', 'Waiting does not help'],
    ['offline', 'Better stay signed in until'],
  ] as const)('%s: says what would help', (server, says) => {
    open('/settings/account/sign-out', { server, unsent: 2 });
    expect(text()).toContain(says);
  });

  it('says that the entries are still here when erasing breaks off or is refused', async () => {
    const port = open('/settings/account/sign-out', { server: 'reset' });
    await press('Sign out');
    const signOut = vi.spyOn(port, 'signOut').mockRejectedValueOnce(new Error('held'));
    await press('Sign out and erase this phone');
    expect(screen.getByRole('alert').textContent).toContain('the entries are still on this phone');
    signOut.mockResolvedValueOnce('offline');
    await press('Sign out and erase this phone');
    expect(title()).toBe('Really sign out?');
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(port.getSnapshot().people).toHaveLength(2);
  });

  it('still says what would be gone if one copy failed', async () => {
    open('/settings/account/sign-out', { server: 'reset' });
    await press('Sign out');
    await press(COPIES[0]!);
    vi.mocked(saveFile).mockResolvedValueOnce(false);
    await press(COPIES[1]!);
    expect(screen.getByRole('alert').textContent).toBe('No copy was saved.');
    expect(text()).toContain('is then gone.');
  });
});
