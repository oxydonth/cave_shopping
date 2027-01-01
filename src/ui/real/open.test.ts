import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../../app/config.ts';
import { openSync } from '../../sync/index.ts';
import { open } from './open.ts';

vi.mock('../../app/config.ts', () => ({ loadConfig: vi.fn() }));
vi.mock('../../sync/index.ts', () => ({ openSync: vi.fn() }));

afterEach(() => vi.unstubAllGlobals());

describe('open', () => {
  it('opens the store for the server the app came from, and tells it the release', async () => {
    vi.stubGlobal('location', { origin: 'https://home.example.test' });
    vi.mocked(loadConfig).mockResolvedValueOnce({ format: 1, release: '1.2.3' });
    await open();
    expect(openSync).toHaveBeenLastCalledWith({
      baseUrl: 'https://home.example.test',
      release: '1.2.3',
    });
    // The very first start without a server knows no release yet.
    vi.mocked(loadConfig).mockResolvedValueOnce(null);
    await open();
    expect(openSync).toHaveBeenLastCalledWith({ baseUrl: 'https://home.example.test' });
  });
});
