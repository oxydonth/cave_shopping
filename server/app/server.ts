// The HTTP server around the service, with how long a request may take to arrive.
import { createServer, type RequestListener, type Server } from 'node:http';

/**
 * The time for the headers must not be the longer one: Node then swaps the two.
 * Requests that are too slow are looked for once a second. Each open connection
 * takes memory: beyond `maxConnections` a new one is closed at once. So an
 * answered one is not kept long for a next request: a flood would keep others
 * out for as long.
 */
export const LIMITS = {
  headersTimeout: 10_000,
  requestTimeout: 30_000,
  connectionsCheckingInterval: 1_000,
  keepAliveTimeout: 1_000,
  maxConnections: 500,
};

export function appServer(handle: RequestListener, limits = LIMITS): Server {
  const { maxConnections, ...times } = limits;
  const server = createServer(times, handle);
  server.maxConnections = maxConnections;
  return server;
}
