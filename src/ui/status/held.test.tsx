import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakePort } from '../fake/port.ts';
import { followServer } from './held.ts';

afterEach(() => vi.restoreAllMocks());

describe('followServer', () => {
  it('puts no listener on the window for a port, which would keep the port for good', () => {
    const added = vi.spyOn(window, 'addEventListener');
    for (let n = 0; n < 3; n++) followServer(createFakePort('week'));
    expect(added).not.toHaveBeenCalled();
  });
});
