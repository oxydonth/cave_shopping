// privacy: sample-data. The invented people of the fake port.
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { openStore, setupOf } from '../fake/scenarios.ts';
import { useSnapshot } from '../port.ts';
import { realProvider } from './provider.tsx';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
