import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import slot from './slot.tsx';

afterEach(cleanup);

describe('the settings placeholder', () => {
  it('names the source of the food values and its licence', () => {
    render(slot.routes!.find((route) => route.path === 'settings')!.element);
    expect(screen.getByText(/Max Rubner-Institut .* CC BY 4\.0 /)).toBeTruthy();
  });
});
