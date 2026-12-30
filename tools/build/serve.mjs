// Serves a build folder on 127.0.0.1 for tests, with the headers of the real
// server, an invented config and 401 on /api/me.
//   node tools/build/serve.mjs <folder> [port]
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHandler, headersFor, listFiles, readRules, send } from './static.ts';

const rules = readRules(fileURLToPath(new URL('./headers.json', import.meta.url)));
const config = { format: 1, release: '0.0.0-test' };

/** `override` answers a request itself when it returns true. */
export async function serve({ dir, port = 0, override }) {
  const root = path.resolve(dir);
  const server = createServer((request, response) => {
    if (override?.(request, response)) return;
    if (request.url === '/api/me') {
      const headers = { ...headersFor(rules, '/api/me'), 'Content-Type': 'application/json' };
      return send(response, 401, headers, '{"error":"signedOut"}');
    }
    // The list is read per request, so a test can swap the build behind the server.
    createStaticHandler({ files: listFiles(root), rules, config })(request, response);
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });
  return {
    port: server.address().port,
    url: `http://127.0.0.1:${server.address().port}`,
    close: () =>
      new Promise((resolve) => {
        server.close(resolve);
        server.closeAllConnections();
      }),
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [dir = 'dist', port = '4173'] = process.argv.slice(2);
  console.log((await serve({ dir, port: Number(port) })).url);
}
