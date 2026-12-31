// Every route of WP6 in every scenario renders, and shows only its title without a port.
import { cleanup, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { RouterProvider } from 'react-router/dom';
import { afterEach, describe, expect, it } from 'vitest';
import { createFakePort, FAKE_TODAY, SCENARIO_NAMES } from './fake/index.tsx';
import { PortProvider } from './port.ts';
import slot from './slot.tsx';

afterEach(cleanup);

const paths = slot.routes.map((r) => r.path!.replace(':id', 'ash').replace(':batchId', 'plan-1-3-dinner'));

const open = (path: string) => (
  <RouterProvider router={createMemoryRouter(slot.routes, { initialEntries: [`/${path}`] })} />
);

describe.each(paths)('%s', (path) => {
  it.each(SCENARIO_NAMES)('renders in %s', (scenario) => {
    render(
      <PortProvider port={createFakePort(scenario)} today={FAKE_TODAY}>
        {open(path)}
      </PortProvider>,
    );
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('shows the placeholder while there is no port', () => {
    render(open(path));
    expect(screen.getByText('Nothing here yet.')).toBeTruthy();
  });
});

describe('the way to the first start', () => {
  it.each([
    ['firstStart', 'Welcome'],
    ['secondPhone', 'Welcome'],
    ['signInAgain', 'List'],
  ] as const)('%s', (scenario, title) => {
    render(
      <PortProvider port={createFakePort(scenario)} today={FAKE_TODAY}>
        {open('list')}
      </PortProvider>,
    );
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(title);
  });
});
