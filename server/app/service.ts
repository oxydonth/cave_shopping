// The service in front of the database: the checks every request of /api/ passes,
// in the order of WP-5 section 6, and the app's files beside them.
import { createHash, createHmac } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { headersFor, requestPath, send, type HeaderRule } from '../../tools/build/static.ts';
import type { Database, Query } from './database.ts';
import { Refused, type Call, type Session } from './handlers.ts';
import { Busy, queued, type Derive } from './password.ts';
import { API, OUTSIDE } from './routes.ts';
import { COOKIE, RULES, type Rules } from './rules.ts';
import type { Status } from './status.ts';

const MAX_BODY = 2 * 1024 * 1024;
const SESSION_SECONDS = 180 * 86_400;

export interface Options {
  database: Database;
  /** The one address the app is opened at. */
  origin: string;
  /** The server's key for network accounts; without it nobody is told apart. */
  key: Buffer | null;
  status: () => Status;
  /** Gets the route, the status and the database's code, never anything sent. */
  log: (line: string) => void;
  /** Called when the database is not set up as it must be; the service must end. */
  unsafe: () => void;
  headers?: HeaderRule[];
  derive?: Derive;
  rules?: Partial<Rules>;
  /** Everything outside /api/. */
  files: (request: IncomingMessage, response: ServerResponse) => void;
}

/** The body, or null if it is longer than allowed. */
function bodyOf(request: IncomingMessage): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    const parts: Buffer[] = [];
    let size = 0;
    request.on('data', (part: Buffer) => {
      size += part.length;
      if (size <= MAX_BODY) parts.push(part);
      else {
        parts.length = 0;
        resolve(null);
      }
    });
    request.on('end', () => resolve(Buffer.concat(parts)));
    request.on('error', reject);
  });
}

function objectIn(body: Buffer): object {
  try {
    const value: unknown = JSON.parse(body.toString('utf8'));
    if (typeof value === 'object' && value !== null && !Array.isArray(value)) return value;
  } catch {
    // Not JSON.
  }
  throw new Refused(400, 'request');
}

/** A code for the phone, and the database's code for the log. Never a message. */
function refusalOf(error: unknown): { status: number; code: string; state?: string } {
  if (error instanceof Refused) return { status: error.status, code: error.code };
  if (error instanceof Busy) return { status: 503, code: 'busy' };
  const found = (error as { code?: unknown } | null)?.code;
  const state = typeof found === 'string' && /^[0-9A-Z_]{5,20}$/.test(found) ? found : undefined;
  const kind = state?.slice(0, 2);
  if (state === '53100') return { status: 507, code: 'full', state };
  if (state === '42501') return { status: 403, code: 'denied', state };
  if (kind === '22' || kind === '23') return { status: 400, code: 'request', state };
  // Not reached at all, or gone.
  if (state?.startsWith('E') || kind === '08' || kind === '57')
    return { status: 503, code: 'unavailable', state };
  return { status: 500, code: 'server', state };
}

export function createService(options: Options) {
  const { database, key, log } = options;
  const rules = { ...RULES, ...options.rules };
  const derive = queued(options.derive);
  const headers = options.headers ?? [];
  let safe = false;

  /** `PUBLIC` must not create temporary objects (WP-16 section 4). */
  async function check(): Promise<boolean> {
    if (safe) return true;
    const [found] = await database.transaction((query) =>
      query<{ open: boolean }>(
        "select has_database_privilege('public', current_database(), 'temporary') as open",
      ),
    );
    if (found!.open) options.unsafe();
    else safe = true;
    return safe;
  }

  const cookie = (value: string, seconds: number) =>
    `${COOKIE}=${value}; ${rules.cookieAttributes}; Max-Age=${seconds}`;

  async function answer(request: IncomingMessage, path: string) {
    const route = API.find((r) => r.method === request.method && r.path === path);
    if (!route) throw new Refused(404, 'unknown');
    const login = rules.login(request);
    if (login === null) throw new Refused(403, 'network');
    let body: object = {};
    if (route.method === 'POST') {
      if (!rules.ownPage(request, options.origin)) throw new Refused(403, 'origin');
      const type = request.headers['content-type']?.split(';')[0]!.trim().toLowerCase();
      if (type !== 'application/json') throw new Refused(400, 'request');
      const sent = await bodyOf(request);
      if (sent === null) throw new Refused(413, 'too_large');
      body = objectIn(sent);
    }
    const number = rules.cookie(request);
    if (number === undefined) throw new Refused(400, 'request');
    if (route.stores && options.status().full) throw new Refused(507, 'full');
    if (key === null || !(await check())) throw new Refused(503, 'unavailable');

    const network = createHmac('sha256', key).update(login).digest();
    const token =
      number === null ? null : createHash('sha256').update(Buffer.from(number, 'base64url')).digest();
    const run = <T>(fn: (query: Query) => Promise<T>): Promise<T> =>
      database.transaction(async (query) => {
        await query(
          "select set_config('caveshop.session', $1, true), set_config('caveshop.network', $2, true)",
          [token?.toString('hex') ?? '', network.toString('hex')],
        );
        return fn(query);
      });

    let session: Session | null = null;
    let renewed = false;
    if (!route.open) {
      const [found] = await run((query) =>
        query<{ name: string; person_id: string | null; renewed: boolean }>(
          'select * from private.session_info()',
        ),
      );
      if (!found) throw new Refused(401, 'signed_out');
      session = { name: found.name, personId: found.person_id };
      renewed = found.renewed;
    }

    const call: Call = {
      body,
      network,
      token,
      session,
      run,
      derive,
      notices: () => options.status().notices,
    };
    const made = await route.handle(call);
    // A session in use lasts on: so does its cookie.
    const set =
      made.cookie === undefined
        ? renewed
          ? cookie(number!, SESSION_SECONDS)
          : null
        : made.cookie === null
          ? cookie('', 0)
          : cookie(made.cookie.toString('base64url'), SESSION_SECONDS);
    return { status: 200, body: made.body, set };
  }

  async function api(request: IncomingMessage, response: ServerResponse, path: string): Promise<void> {
    const common = { ...headersFor(headers, path), ...rules.headers };
    try {
      const made = await answer(request, path);
      if (made.set !== null) response.setHeader('Set-Cookie', made.set);
      send(response, made.status, common, JSON.stringify(made.body));
    } catch (error) {
      const { status, code, state } = refusalOf(error);
      const known = API.some((r) => r.path === path) ? path : 'unknown';
      log(`${known} ${status}${state ? ` ${state}` : ''}`);
      // Whatever was not read of the body is thrown away.
      request.resume();
      send(response, status, common, JSON.stringify({ error: code }));
    }
  }

  return {
    check,
    handle(request: IncomingMessage, response: ServerResponse): void {
      const path = requestPath(request);
      if (path !== null && (path === '/api' || path.startsWith('/api/'))) {
        void api(request, response, path);
        return;
      }
      const outside = OUTSIDE.find((r) => r.path === path);
      (outside?.handle ?? options.files)(request, response);
    },
  };
}
