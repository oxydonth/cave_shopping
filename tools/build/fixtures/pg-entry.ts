// A server entry that imports `pg`, to prove that it bundles into one file.
import { createServer } from 'node:http';
import pg from 'pg';

const server = createServer((_request, response) => {
  const client = new pg.Client({ host: '127.0.0.1', port: 1 });
  const pool = new pg.Pool();
  response.end(JSON.stringify({ query: typeof client.query, pooled: pool.totalCount }));
});
server.listen(process.env.APP_SOCKET);
process.on('SIGTERM', () => server.close(() => process.exit(0)));
