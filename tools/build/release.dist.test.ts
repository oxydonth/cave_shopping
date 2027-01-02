// The release package and the first server. Needs `build` and `build:server`.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SERVES_API, STORE_VERSION } from '../../src/sync/store-version.ts';
import { checkServer } from './check-server.mjs';
import { get, node, root, start, tmp } from './dist-helpers.ts';
import { HOSTS, scanRelease, scanText } from './release-scan.ts';

const canary = ['canary', 'value', String(Date.now())].join('-');
const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as { version: string };
const name = `release-${version}.tar.gz`;
const out = tmp('release');
const unpacked = tmp('unpacked');

function release(folder: string) {
  const app = tmp('app');
  // A build with canary variables set: nothing of them may arrive.
  node(['node_modules/vite/bin/vite.js', 'build', '--outDir', app, '--emptyOutDir'], {
    VITE_CANARY: canary,
    CAVE_CANARY: canary,
  });
  node(['tools/build/release.mjs', '--out', folder, '--app', app]);
  return readFileSync(path.join(folder, name));
}

beforeAll(() => {
  release(out);
  execFileSync('tar', ['-xzf', path.join(out, name), '-C', unpacked]);
});

describe('release package', () => {
  it('has the layout the server expects', () => {
    expect(readdirSync(unpacked).sort()).toEqual(
      ['app', 'headers.json', 'migrations', 'release.json', 'server']
        .concat(existsSync(path.join(root, 'deploy')) ? ['deploy'] : [])
        .sort(),
    );
    expect(existsSync(path.join(unpacked, 'app/index.html'))).toBe(true);
    expect(existsSync(path.join(unpacked, 'server/main.mjs'))).toBe(true);
    const info = JSON.parse(readFileSync(path.join(unpacked, 'release.json'), 'utf8'));
    expect(info).toEqual({
      format: 1,
      version,
      commit: expect.stringMatching(/^[0-9a-f]{40}$/),
      storeVersion: STORE_VERSION,
      api: true,
    });
    // A server that answers /api/ needs its database.
    expect(SERVES_API).toBe(true);
    expect(readdirSync(path.join(unpacked, 'migrations'))).toContain('roles.sql');
  });

  it('comes with its checksum', () => {
    const sum = createHash('sha256')
      .update(readFileSync(path.join(out, name)))
      .digest('hex');
    expect(readFileSync(path.join(out, `${name}.sha256`), 'utf8')).toBe(`${sum}  ${name}\n`);
  });

  it('is identical for two builds of one commit', () => {
    expect(release(tmp('again')).equals(readFileSync(path.join(out, name)))).toBe(true);
  });
});

describe('no address, key or path', () => {
  it('is in a release', () => {
    expect(scanRelease(unpacked, [canary])).toEqual([]);
  });

  // Put together here, so that no such value stands in the repository.
  const planted: [string, string][] = [
    ['canary', canary],
    ['private address', ['192', '168', '7', '9'].join('.')],
    ['private address', ['100', '101', '2', '3'].join('.')],
    ['tailnet name', ['box', 'tail0000', 'ts', 'net'].join('.')],
    ['private key', ['-----BEGIN ', 'PRIVATE', ' KEY-----'].join('')],
    ['database address with a password', ['postgres://', 'u', ':', 'p4ss', '@', 'db/x'].join('')],
    ['home folder', ['', 'home', 'someone', 'x'].join('/')],
    ['host unreviewed.example', ['https:/', 'unreviewed.example', 'x'].join('/')],
    ['host unreviewed.example', ['', '', 'unreviewed.example', 'x'].join('/')],
    ['host unreviewed.example', ['wss:/', 'unreviewed.example', 'x'].join('/')],
    ['host unreviewed.example', ['https:', '', 'unreviewed.example'].join('\\/')],
  ];

  it.each(planted)('fails on a planted %s', (what, value) => {
    const copy = tmp('planted');
    cpSync(unpacked, copy, { recursive: true });
    writeFileSync(path.join(copy, 'app/planted.js'), `const x = "${value}";`);
    expect(scanRelease(copy, [canary])).toContain(`app/planted.js: ${what}`);
  });

  it('fails on a config file', () => {
    const copy = tmp('planted');
    cpSync(unpacked, copy, { recursive: true });
    writeFileSync(path.join(copy, 'app/config.json'), '{}');
    expect(scanRelease(copy)).toEqual(['app/config.json: a config file']);
  });

  it('lists only hosts that are used', () => {
    expect(scanText('nothing')).toEqual([]);
    const text = readdirSync(unpacked, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => readFileSync(path.join(entry.parentPath, entry.name), 'latin1'))
      .join('\n');
    expect([...HOSTS].filter((host) => !text.includes(`//${host}`))).toEqual([]);
  });
});

describe('the first server', () => {
  let server: Awaited<ReturnType<typeof start>>;
  const folder = tmp('served');

  beforeAll(async () => {
    cpSync(unpacked, folder, { recursive: true });
    server = await start(path.join(folder, 'server/main.mjs'));
  });
  afterAll(async () => void (await server?.stop()));

  it('passes check-server', async () => {
    expect(await checkServer({ socket: server.socket })).toEqual([]);
    expect(node(['tools/build/check-server.mjs', '--socket', server.socket])).toContain('server: pass');
  });

  it('delivers its release in /config.json', async () => {
    const { body } = await get(server.socket, '/config.json');
    expect(JSON.parse(body)).toEqual({ format: 1, release: version });
  });

  it('gives 404 outside app/', async () => {
    for (const urlPath of [
      '/release.json',
      '/../release.json',
      '/%2e%2e/%2e%2e/etc/passwd',
      '/api/nothing',
    ]) {
      expect((await get(server.socket, urlPath)).status, urlPath).toBe(404);
    }
  });

  // As the server's update asks it, without a database (WP-16).
  it.each(['/api/me', '/api/live'])(
    'answers %s only to who comes through the private network',
    async (path) => {
      expect((await get(server.socket, path)).status).toBe(403);
      const known = { 'tailscale-user-login': 'invented' };
      expect((await get(server.socket, path, known)).status).toBe(401);
    },
  );

  it('opens its socket to the owner and the group only', () => {
    expect(execFileSync('stat', ['-c', '%a', server.socket], { encoding: 'utf8' }).trim()).toBe('660');
  });

  it('fails check-server with a removed header', async () => {
    const file = path.join(folder, 'headers.json');
    const rules = JSON.parse(readFileSync(file, 'utf8'));
    delete rules.rules[0].headers['Referrer-Policy'];
    writeFileSync(file, JSON.stringify(rules));
    const broken = await start(path.join(folder, 'server/main.mjs'));
    try {
      expect(await checkServer({ socket: broken.socket })).toContain(
        '/: header Referrer-Policy is missing or different',
      );
    } finally {
      await broken.stop();
    }
  });

  it('refuses to start beside a live server, which keeps its socket', async () => {
    const second = spawnSync(process.execPath, [path.join(folder, 'server/main.mjs')], {
      env: { ...process.env, APP_SOCKET: server.socket },
      encoding: 'utf8',
      timeout: 10_000,
    });
    expect(second.status).toBe(1);
    expect(second.stderr).toContain('Another server answers');
    expect((await get(server.socket, '/config.json')).status).toBe(200);
  });

  it('stops on SIGTERM and replaces the socket of a killed server', async () => {
    const main = path.join(folder, 'server/main.mjs');
    const first = await start(main);
    await first.stop('SIGKILL');
    expect(existsSync(first.socket)).toBe(true);
    const second = await start(main, first.socket);
    expect((await get(second.socket, '/config.json')).status).toBe(200);
    expect(await second.stop()).toBe(0);
  });
});
