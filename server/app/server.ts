// The HTTP server around the service, with how long a request may take to arrive.
import { createServer, type RequestListener, type Server } from 'node:http';

/**
 * The time for the headers must not be the longer one: Node then swaps the two.
 * Requests that are too slow are looked for once a second.
 */
export const LIMITS = {
  headersTimeout: 10_000,
  requestTimeout: 30_000,
  connectionsCheckingInterval: 1_000,
};

export const appServer = (handle: RequestListener, limits = LIMITS): Server => createServer(limits, handle);
