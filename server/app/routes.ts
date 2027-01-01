// Every address of the service besides the app's files. WP15 adds its line for
// /api/barcode, WP16 the one for /status/.
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  changePassword,
  claim,
  me,
  pull,
  push,
  settleWipe,
  share,
  signIn,
  signOut,
  wipe,
  type Handler,
} from './handlers.ts';

export interface ApiRoute {
  method: 'GET' | 'POST';
  path: string;
  /** `live`: the stream of live.ts instead of one answer. */
  handle: Handler | 'live';
  /** Answered without a session. */
  open?: true;
  /** Refused while the server is full. */
  stores?: true;
  /** Takes many rows: read only with a session, and longer than the others. */
  large?: true;
}

export const API: ApiRoute[] = [
  { method: 'POST', path: '/api/signin', handle: signIn, open: true },
  // The cookie is enough: also where the phone's network login has changed.
  { method: 'POST', path: '/api/signout', handle: signOut, open: true },
  { method: 'POST', path: '/api/password', handle: changePassword },
  { method: 'GET', path: '/api/me', handle: me },
  { method: 'POST', path: '/api/claim', handle: claim },
  { method: 'POST', path: '/api/share', handle: share },
  { method: 'POST', path: '/api/pull', handle: pull },
  { method: 'POST', path: '/api/push', handle: push, stores: true, large: true },
  { method: 'POST', path: '/api/wipe', handle: wipe },
  { method: 'POST', path: '/api/settle-wipe', handle: settleWipe },
  { method: 'GET', path: '/api/live', handle: 'live' },
];

/** Outside /api/ and its checks, so that they work while the database is down. */
export const OUTSIDE: {
  path: string;
  handle: (request: IncomingMessage, response: ServerResponse) => void;
}[] = [];
