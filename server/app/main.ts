// The first server: files, headers and /config.json, on a Unix socket only.
// WP5 takes it over.
import { chmodSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHandler, listFiles, readRules } from '../../tools/build/static.ts';

const socket = process.env.APP_SOCKET ?? '/run/caveshop/app.sock';
const root = process.env.APP_ROOT ?? path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const release = JSON.parse(readFileSync(path.join(root, 'release.json'), 'utf8')) as { version: string };

const server = createServer(
  createStaticHandler({
    files: listFiles(path.join(root, 'app')),
    rules: readRules(path.join(root, 'headers.json')),
    config: { format: 1, release: release.version },
  }),
);

// A socket left behind by a killed process would block the next start.
try {
  if (lstatSync(socket).isSocket()) unlinkSync(socket);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

server.listen(socket, () => {
  // Only the owner and the folder's group, which the two containers share.
  chmodSync(socket, 0o660);
  console.log(`release ${release.version} is listening`);
});

process.on('SIGTERM', () => {
  server.close();
  server.closeAllConnections();
});
