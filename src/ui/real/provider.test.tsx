// privacy: sample-data. The invented people of the fake port.
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openStore, setupOf } from '../fake/scenarios.ts';
import '../list/routes.tsx';
import { useSnapshot } from '../port.ts';
import { realProvider } from './provider.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

const People = () => <p>{useSnapshot((s) => s.people.length)} people</p>;

describe('the provider of the release', () => {
  it('opens the store once and hands the screens its port', async () => {
    const open = vi.fn(async () => openStore(setupOf('week', '2027-01-06'), '2027-01-06'));
    const Provider = realProvider(open);
    const show = () =>
      render(
        <Provider>
          <People />
        </Provider>,
      );
    show();
    expect(await screen.findByText('2 people')).toBeDefined();
    cleanup();
    show();
    expect(await screen.findByText('2 people')).toBeDefined();
    expect(open).toHaveBeenCalledOnce();
  });

  it('makes the list anew on a new day: when opened, when back in front and by itself', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] });
    const at = (day: number) => vi.setSystemTime(new Date(`2027-01-0${day}T11:00:00Z`));
    at(6);
    const store = openStore(setupOf('week', '2027-01-06'), '2027-01-06');
    const edit = vi.spyOn(store, 'edit');
    const Provider = realProvider(async () => store);
    render(
      <Provider>
        <People />
      </Provider>,
    );
    await screen.findByText('2 people');
    await vi.waitFor(() => expect(edit).toHaveBeenCalledTimes(1));
    const back = () => document.dispatchEvent(new Event('visibilitychange'));
    await act(async () => back());
    expect(edit).toHaveBeenCalledTimes(1);
    at(7);
    await act(async () => back());
    expect(edit).toHaveBeenCalledTimes(2);
    at(8);
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(edit).toHaveBeenCalledTimes(3);
    cleanup();
    at(9);
    back();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(edit).toHaveBeenCalledTimes(3);
  });

  it('says so if the store does not open, and offers to try again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Provider = realProvider(async () => {
      throw new Error('no database');
    });
    render(<Provider>never</Provider>);
    expect(await screen.findByRole('button', { name: 'Try again' })).toBeDefined();
    expect(document.body.textContent).toContain('could not open its data');
    expect(document.body.textContent).not.toContain('never');
  });
});
