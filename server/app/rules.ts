// What a request must bring, and what the cookie is. Kept apart so that the tests
// can break each rule on purpose.
import { createHmac } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

export const COOKIE = '__Host-caveshop';

const only = (request: IncomingMessage, header: string): string | null => {
  const found = request.headersDistinct[header];
  return found?.length === 1 ? found[0]! : null;
};

export interface Rules {
  /** The one network account that Tailscale names; null refuses. */
  login(request: IncomingMessage): string | null;
  /** A change comes from our own page. */
  ownPage(request: IncomingMessage, origin: string): boolean;
  /** The cookie's number; null without one, undefined if it is no proper one. */
  cookie(request: IncomingMessage): string | null | undefined;
  cookieAttributes: string;
  /** What the database keeps of a network account. */
  network(key: Buffer, login: string): Buffer;
  /** Headers of every answer of /api/. No CORS header is among them. */
  headers: Record<string, string>;
}

export const RULES: Rules = {
  login: (request) => only(request, 'tailscale-user-login') || null,
  ownPage: (request, origin) =>
    origin !== '' &&
    only(request, 'origin') === origin &&
    (request.headersDistinct['sec-fetch-site'] ?? []).every((site) => site === 'same-origin'),
  cookie: (request) => {
    const found = (request.headers.cookie ?? '')
      .split(';')
      .map((part) => part.trim())
      .filter((part) => part.startsWith(`${COOKIE}=`));
    if (found.length === 0) return null;
    const value = found[0]!.slice(COOKIE.length + 1);
    return found.length === 1 && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : undefined;
  },
  cookieAttributes: 'Secure; HttpOnly; SameSite=Strict; Path=/',
  network: (key, login) => createHmac('sha256', key).update(login).digest(),
  headers: { 'Cache-Control': 'no-store', 'Content-Type': 'application/json; charset=utf-8' },
};
