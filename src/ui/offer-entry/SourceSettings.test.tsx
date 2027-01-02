// The shops of the household, chosen on their page over the fake port.
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { rowId } from '../../sync/ids.ts';
import { createFakePort, type FakePort } from '../fake/index.tsx';
import { PortProvider } from '../port.ts';
import { ShopsScreen, ShopsSetting } from './SourceSettings.tsx';

const TODAY = '2027-01-06';

afterEach(cleanup);

function open(port: FakePort, element = <ShopsScreen />) {
  const router = createMemoryRouter([{ path: '/', element }]);
  render(
    <PortProvider port={port} today={TODAY}>
      <RouterProvider router={router} />
    </PortProvider>,
  );
  return userEvent.setup();
}

/** A household that has switched no shop on. */
async function unchosen(): Promise<FakePort> {
  const port = createFakePort('real', { today: TODAY });
  await port.dispatch({
    opId: crypto.randomUUID(),
    kind: 'rows',
    puts: port.getSnapshot().shops.map(({ chain }) => ({
      table: 'chains',
      id: rowId('chains', { slug: chain }),
      patch: { slug: chain, enabled: false },
    })),
  });
  return port;
}

const text = () => document.body.textContent!.replace(/[\u2068\u2069]/g, '');
const shops = (port: FakePort) => port.getSnapshot().shops.filter((shop) => shop.isOn);
const section = (name: string) => within(screen.getByRole('region', { name }));

describe("the household's shops", () => {
  it('are switched on with all that is known of them, and say where offers come from', async () => {
    const port = await unchosen();
    const user = open(port);
    expect(shops(port)).toEqual([]);

    await user.click(section('Aldi Nord').getByRole('checkbox', { name: /We shop here/ }));
    await vi.waitFor(() => expect(shops(port)).toHaveLength(1));
    expect(shops(port)[0]).toMatchObject({ chain: 'aldi-nord', name: 'Aldi Nord', hasCard: false });
    expect(port.getSnapshot().sources.find((one) => one.chain === 'aldi-nord')).toMatchObject({
      mode: 'auto',
      enabled: true,
    });
    expect(text()).toContain('Aldi Nord: offers are read automatically. None have arrived yet.');

    await user.click(section('Aldi Nord').getByRole('checkbox', { name: /card/ }));
    await vi.waitFor(() => expect(shops(port)[0]!.hasCard).toBe(true));
    await user.click(section('Aldi Nord').getByRole('checkbox', { name: /automatically/ }));
    await vi.waitFor(() => expect(text()).toContain('Aldi Nord: no offers are read'));
  });

  it('take a branch code only as DE and four digits', async () => {
    const port = await unchosen();
    const user = open(port);
    await user.click(section('Kaufland').getByRole('checkbox', { name: /We shop here/ }));
    // The made-up household knows the shop already, without a reader.
    await user.click(await screen.findByRole('checkbox', { name: /automatically/ }));
    const code = await screen.findByRole('textbox', { name: 'Branch code' });
    expect(text()).toContain('the branch code is missing');
    await user.type(code, '123');
    await user.click(screen.getByRole('button', { name: 'Save the code' }));
    expect(text()).toContain('DE and four digits.');
    await user.clear(code);
    await user.type(code, 'de0000');
    await user.click(screen.getByRole('button', { name: 'Save the code' }));
    await vi.waitFor(() =>
      expect(port.getSnapshot().sources.find((one) => one.chain === 'kaufland')?.branchCode).toBe('DE0000'),
    );
  });

  it('take others by their name, and no sixth one', async () => {
    const port = await unchosen();
    const user = open(port);
    const add = async (name: string) => {
      const field = screen.getByRole('textbox', { name: 'Name of the shop' });
      await user.clear(field);
      await user.type(field, name);
      await user.click(screen.getByRole('button', { name: 'Add the shop' }));
    };
    for (const [n, name] of ['North', 'South', 'East', 'West', 'Corner'].entries()) {
      await add(name);
      await vi.waitFor(() => expect(shops(port)).toHaveLength(n + 1));
    }
    expect(text()).toContain('Corner: no offers are read, so its prices are estimated.');
    await add('Sixth');
    expect(await screen.findByText('Turn one off first. At most 5 shops can be on.')).toBeTruthy();
    await user.click(section('Penny').getByRole('checkbox', { name: /We shop here/ }));
    expect(shops(port).map((shop) => shop.name)).not.toContain('Penny');
    expect(shops(port)).toHaveLength(5);

    // The same name again opens the same shop.
    await user.click(section('Corner').getByRole('checkbox', { name: /We shop here/ }));
    await vi.waitFor(() => expect(shops(port)).toHaveLength(4));
    await add('corner');
    await vi.waitFor(() => expect(shops(port)).toHaveLength(5));
    expect(port.getSnapshot().shops.filter((shop) => shop.chain === 'corner')).toMatchObject([
      { name: 'Corner', isOn: true },
    ]);
  });

  it('are named in the settings', async () => {
    const port = await unchosen();
    open(port, <ShopsSetting />);
    expect(text()).toContain('None chosen');
    await act(() =>
      port.dispatch({
        opId: crypto.randomUUID(),
        kind: 'rows',
        puts: [
          {
            table: 'chains',
            id: rowId('chains', { slug: 'penny' }),
            patch: { slug: 'penny', name: 'Penny', enabled: true },
          },
        ],
      }),
    );
    expect(text()).toContain('Penny');
  });
});
