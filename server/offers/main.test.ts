// The program prints fixed words only, whatever goes wrong.
import { execFile } from 'node:child_process';
import { createServer, type AddressInfo, type Socket } from 'node:net';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const program = fileURLToPath(new URL('./main.ts', import.meta.url));
// what an error's text could hold
const SECRET = 'DE0000 https://shop.test/ Testtitel';

// at the first connection the program opens, the given thing happens
const atConnect = (what: string) =>
  `data:text/javascript,import net from 'node:net';const c=net.Socket.prototype.connect;` +
  `net.Socket.prototype.connect=function(...a){setImmediate(()=>{${what}});return c.apply(this,a)}`;

// a database that takes a connection and says nothing, so the program is still waiting
const held: Socket[] = [];
const silent = createServer((socket) => void held.push(socket));
let port = 0;
beforeAll(async () => {
  await new Promise<void>((done) => silent.listen(0, '127.0.0.1', done));
  port = (silent.address() as AddressInfo).port;
});
afterAll(() => {
  for (const socket of held) socket.destroy();
  silent.close();
});

const run = (args: string[], node: string[] = [], at = 1) =>
  new Promise<{ code: number; output: string }>((done) => {
    const child = execFile(
      process.execPath,
      ['--experimental-strip-types', '--no-warnings', ...node, program, ...args],
      { env: { PGHOST: '127.0.0.1', PGPORT: String(at), PGDATABASE: 'none' }, timeout: 45_000 },
      (_, stdout, stderr) => done({ code: child.exitCode!, output: stdout + stderr }),
    );
  });

describe('the offer program', () => {
  it('wants a shop it can read', async () => {
    for (const args of [[], ['lidl'], ['toString']]) {
      expect(await run(args)).toEqual({
        code: 2,
        output: 'usage: offers kaufland | aldi-nord | penny | prices aldi-nord\n',
      });
    }
  });

  // nothing listens on port 1
  it('says only that it failed where the database is not reached', async () => {
    expect(await run(['penny'])).toEqual({ code: 1, output: 'penny failed\n' });
  });

  it.each([
    ['an exception', `throw new Error('${SECRET}')`],
    ['a rejected promise', `Promise.reject(new Error('${SECRET}'))`],
  ])('says only that it crashed on %s outside all handlers', async (_, what) => {
    expect(await run(['kaufland'], ['--import', atConnect(what)], port)).toEqual({
      code: 1,
      output: 'kaufland crash\n',
    });
  });
});
