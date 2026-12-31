// The service in front of the database: the checks every request of /api/ passes,
// in the order of WP-5 section 6, and the app's files beside them.
import { createHash } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { headersFor, requestPath, send, type HeaderRule } from '../../tools/build/static.ts';
import { bodyOf, LARGE_BODY, room, SMALL_BODY, tooManyValues } from './body.ts';
import type { Database, Query, Transaction } from './database.ts';
import { Refused, type Call, type Session } from './handlers.ts';
import { createLive, type Watcher } from './live.ts';
import { Busy, hashPlaces, type Derive, type Places } from './password.ts';
import { API, OUTSIDE } from './routes.ts';
import { COOKIE, RULES, type Rules } from './rules.ts';
import type { Status } from './status.ts';

const SESSION_SECONDS = 180 * 86_400;

/** How long a reader has to take an answer, before the connection is cut. */
export const SEND_TIMEOUT = 60_000;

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
  /** Replaced by the tests, which break it on purpose. */
  places?: Places;
  rules?: Partial<Rules>;
  /** `SEND_TIMEOUT`, shorter in tests. */
  sendTimeout?: number;
  /** How often a live stream's session is asked after; shorter in tests. */
  liveEvery?: number;
  /** Everything outside /api/. */
  files: (request: IncomingMessage, response: ServerResponse) => void;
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

/** One answer, or a stream to open. */
type Made = { set: string | null } & (
  { body: object; stream?: never } | { stream: { login: string; who: () => Promise<Watcher | null> } }
);

export function createService(options: Options) {
  const { database, key, log } = options;
  const rules = { ...RULES, ...options.rules };
  const places = options.places ?? hashPlaces(options.derive);
  // Requests at work, and bodies of many rows: a phone sends those one at a time.
  const atWork = room(32, 4);
  const largeRoom = room(2, 1);
  // Answers on their way: a reader that is slow, or takes nothing, holds them.
  const sending = room(96, 24);
  // Streams stay open, so they have limits of their own.
  const live = createLive(database, options.liveEvery);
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

  /**
   * Counts an answer until it is gone, or until what is returned is called. Throws
   * `Busy` for one too many.
   */
  function count(request: IncomingMessage, response: ServerResponse): () => void {
    const free = sending(rules.login(request) ?? '');
    const { socket } = request;
    const gone = () => {
      response.off('close', gone);
      socket.off('close', gone);
      free();
    };
    response.once('close', gone);
    // One waiting behind another on a connection that ends is not told itself.
    socket.once('close', gone);
    return gone;
  }

  /** Cuts off who does not take the answer in time. */
  function inTime(response: ServerResponse): void {
    const late = setTimeout(() => response.destroy(), options.sendTimeout ?? SEND_TIMEOUT);
    // A response already closed never says so again: the timer must not hold the program.
    late.unref();
    response.once('close', () => clearTimeout(late));
  }

  /**
   * What is still coming of a body after its answer is read and dropped: a
   * connection that ends while a phone is still sending can lose the answer on the
   * way. Only for a body longer than any that is taken, or of no told length, the
   * connection ends. Either way the request has `requestTimeout` to arrive.
   */
  function drop(request: IncomingMessage, response: ServerResponse): void {
    if (request.complete || Number(request.headers['content-length']) <= LARGE_BODY) request.resume();
    else response.setHeader('Connection', 'close');
  }

  const cookie = (value: string, seconds: number) =>
    `${COOKIE}=${value}; ${rules.cookieAttributes}; Max-Age=${seconds}`;

  /** The JSON object that was sent, read only as far as this route allows. */
  async function received(request: IncomingMessage, large: boolean): Promise<object> {
    const sent = await bodyOf(request, large ? LARGE_BODY : SMALL_BODY);
    if (sent === null || tooManyValues(sent)) throw new Refused(413, 'too_large');
    return objectIn(sent);
  }

  /**
   * Every check that needs no body comes first, and every one that needs no
   * database before those that do. `done` frees what was taken. A request that
   * stays open (`/api/live`) must give its place back before it streams.
   */
  async function answer(request: IncomingMessage, path: string, done: (() => void)[]): Promise<Made> {
    const route = API.find((r) => r.method === request.method && r.path === path);
    if (!route) throw new Refused(404, 'unknown');
    const login = rules.login(request);
    if (login === null) throw new Refused(403, 'network');
    if (route.method === 'POST') {
      if (!rules.ownPage(request, options.origin)) throw new Refused(403, 'origin');
      const type = request.headers['content-type']?.split(';')[0]!.trim().toLowerCase();
      if (type !== 'application/json') throw new Refused(400, 'request');
    }
    const number = rules.cookie(request);
    if (number === undefined) throw new Refused(400, 'request');
    // Without a number there is no session to ask about.
    if (number === null && !route.open) throw new Refused(401, 'signed_out');
    if (route.stores && options.status().full) throw new Refused(507, 'full');
    if (key === null) throw new Refused(503, 'unavailable');
    // Taken before the database is asked, so that nobody floods it.
    done.push(atWork(login));
    if (!(await check())) throw new Refused(503, 'unavailable');

    const network = rules.network(key, login);
    const token =
      number === null ? null : createHash('sha256').update(Buffer.from(number, 'base64url')).digest();
    const claiming =
      (transaction: Transaction) =>
      <T>(fn: (query: Query) => Promise<T>): Promise<T> =>
        transaction(async (query) => {
          await query(
            "select set_config('caveshop.session', $1, true), set_config('caveshop.network', $2, true)",
            [token?.toString('hex') ?? '', network.toString('hex')],
          );
          return fn(query);
        });
    const run = claiming(database.transaction);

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

    if (route.handle === 'live') {
      // Asked again before each signal: the session may have ended. Without
      // `session_info`, which would renew it here, where no new cookie goes out.
      const who = async (): Promise<Watcher | null> => {
        const [found] = await run(async (query) => {
          await query('set local role authenticated');
          return query<{ user_id: string | null; household_id: string | null; person_id: string | null }>(
            `select private.current_user_id() as user_id, private.my_household() as household_id,
               private.my_person() as person_id`,
          );
        });
        return found!.user_id ? { householdId: found!.household_id, personId: found!.person_id } : null;
      };
      return { stream: { login, who }, set: renewed ? cookie(number!, SESSION_SECONDS) : null };
    }

    if (route.large) done.push(largeRoom(login));
    const call: Call = {
      body: route.method === 'POST' ? await received(request, route.large === true) : {},
      network,
      token,
      session,
      run,
      keep: (fn) => database.keep((transaction) => fn(claiming(transaction))),
      place: () => places(network.toString('hex')),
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
    return { body: made.body, set };
  }

  async function api(
    request: IncomingMessage,
    response: ServerResponse,
    path: string,
    counted: () => void,
  ): Promise<void> {
    const common = { ...headersFor(headers, path), ...rules.headers };
    const done: (() => void)[] = [];
    try {
      const made = await answer(request, path, done);
      if (made.set !== null) response.setHeader('Set-Cookie', made.set);
      drop(request, response);
      if (made.stream) {
        await live.open(made.stream.login, response, made.stream.who, common);
        // A stream is none of the answers on their way, and its reader has no limit of time.
        counted();
        return;
      }
      inTime(response);
      send(response, 200, common, JSON.stringify(made.body));
    } catch (error) {
      const { status, code, state } = refusalOf(error);
      const known = API.some((r) => r.path === path) ? path : 'unknown';
      log(`${known} ${status}${state ? ` ${state}` : ''}`);
      drop(request, response);
      inTime(response);
      send(response, status, common, JSON.stringify({ error: code }));
    } finally {
      for (const free of done) free();
    }
  }

  return {
    check,
    /** Ends the live streams and stops listening. */
    close: () => live.close(),
    handle(request: IncomingMessage, response: ServerResponse): void {
      const path = requestPath(request);
      const forApi = path !== null && (path === '/api' || path.startsWith('/api/'));
      let counted: () => void;
      try {
        counted = count(request, response);
      } catch {
        log(`${forApi ? 'api' : 'file'} 503`);
        const common = { ...headersFor(headers, path ?? '/'), ...rules.headers };
        drop(request, response);
        send(response, 503, common, JSON.stringify({ error: 'busy' }));
        return;
      }
      if (forApi) {
        void api(request, response, path, counted);
        return;
      }
      // Nothing outside /api/ takes a body: one that comes is not read.
      const { 'content-length': length, 'transfer-encoding': encoding } = request.headers;
      if (encoding !== undefined || Number(length) > 0) response.shouldKeepAlive = false;
      inTime(response);
      const outside = OUTSIDE.find((r) => r.path === path);
      (outside?.handle ?? options.files)(request, response);
    },
  };
}
