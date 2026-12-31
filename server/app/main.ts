// The service: the app's files, /config.json and /api/, on a Unix socket only.
import { chmodSync, lstatSync, readFileSync, unlinkSync } from 'node:fs';
import { connect } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStaticHandler, listFiles, readRules } from '../../tools/build/static.ts';
import { openDatabase } from './database.ts';
import { appServer } from './server.ts';
import { createService } from './service.ts';
import { statusReader } from './status.ts';

const socket = process.env.APP_SOCKET ?? '/run/caveshop/app.sock';
const root = process.env.APP_ROOT ?? path.dirname(path.dirname(fileURLToPath(import.meta.url)));

const release = JSON.parse(readFileSync(path.join(root, 'release.json'), 'utf8')) as { version: string };

/** The content of a secret's file; null if there is none. */
function secret(file: string): string | null {
  try {
    return readFileSync(file, 'utf8').trim() || null;
  } catch {
    return null;
  }
}

const key = secret(process.env.HEADER_KEY_FILE ?? '/run/secrets/header_key');
const password = secret(process.env.DB_PASSWORD_FILE ?? '/run/secrets/db_app');
const rules = readRules(path.join(root, 'headers.json'));

const database = openDatabase({ user: 'caveshop_app', ...(password ? { password } : {}) });
const service = createService({
  database,
  origin: process.env.APP_ORIGIN ?? '',
  key: key === null ? null : Buffer.from(key),
  status: statusReader(process.env.STATUS_FILE),
  log: (line) => console.log(line),
  unsafe: () => {
    console.error('PUBLIC may create temporary objects in the database: run roles.sql for it');
    process.exit(1);
  },
  headers: rules,
  files: createStaticHandler({
    files: listFiles(path.join(root, 'app')),
    rules,
    config: { format: 1, release: release.version },
  }),
});

const server = appServer(service.handle);

/** Whether a server listens there. Only a refused connection means that none does. */
function answers(file: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const connection = connect(file, () => {
      connection.destroy();
      resolve(true);
    });
    connection.on('error', (error: NodeJS.ErrnoException) => {
      if (error.code === 'ECONNREFUSED' || error.code === 'ENOENT') resolve(false);
      else reject(error);
    });
  });
}

// A socket left behind by a killed process would block the next start. A live one
// belongs to another instance, which must keep it.
try {
  if (lstatSync(socket).isSocket()) {
    if (await answers(socket)) throw new Error(`Another server answers on ${socket}`);
    unlinkSync(socket);
  }
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
}

// While running, an error's text could quote what was sent: only that there was one.
for (const event of ['uncaughtException', 'unhandledRejection'] as const) {
  process.on(event, () => {
    console.error('stopped by an unexpected error');
    process.exit(1);
  });
}

server.listen(socket, () => {
  // Only the owner and the folder's group, which the two containers share.
  chmodSync(socket, 0o660);
  console.log(`release ${release.version} is listening`);
  if (key === null) console.log('no key for network accounts: /api/ answers 503');
  // Files are served even while the database is down.
  else service.check().catch(() => console.log('the database is not reached yet'));
});

process.on('SIGTERM', () => {
  server.close();
  // Its connection that listens would keep the program running.
  void service.close();
  server.closeAllConnections();
  // An open connection to the database would keep the program running.
  database.close().catch(() => {});
});
