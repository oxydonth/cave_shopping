// What the server that delivers the app says about itself. The API is at
// location.origin, so no address is in here or in a build.
import { z } from 'zod';

const schema = z.object({ format: z.literal(1), release: z.string() });
export type AppConfig = z.infer<typeof schema>;

const KEY = 'cave_shopping:config';
const LIMIT_MS = 3000;

function stored(): AppConfig | null {
  try {
    return schema.parse(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return null;
  }
}

async function fetched(): Promise<AppConfig | null> {
  try {
    const response = await fetch('/config.json', {
      cache: 'no-store',
      signal: AbortSignal.timeout(LIMIT_MS),
    });
    if (!response.ok) return null;
    const config = schema.parse(await response.json());
    try {
      localStorage.setItem(KEY, JSON.stringify(config));
    } catch {
      // Storage full or forbidden: the next start asks again.
    }
    return config;
  } catch {
    return null;
  }
}

/** The stored copy at once, refreshed in the background; without one, the server's. */
export async function loadConfig(): Promise<AppConfig | null> {
  const copy = stored();
  const fresh = fetched();
  return copy ?? fresh;
}
