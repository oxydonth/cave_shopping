import { afterEach, describe, expect, it, vi } from 'vitest';
import { openSync } from '../../sync/index.ts';
import { open } from './open.ts';

vi.mock('../../sync/index.ts', () => ({ openSync: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe('open', () => {
  it("opens the store for the server the app came from, and tells it the app's own release", async () => {
    vi.stubGlobal('location', { origin: 'https://home.example.test' });
    // Not what the server says of itself: an old app that is reloaded would count as updated.
    vi.stubGlobal('__APP_VERSION__', '1.2.3');
    await open();
    expect(openSync).toHaveBeenLastCalledWith({
      baseUrl: 'https://home.example.test',
      release: __APP_VERSION__,
    });
  });
});
