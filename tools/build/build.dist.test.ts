// What the builds contain. Needs nothing built: every build here goes to its own folder.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { build, type Plugin } from 'vite';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { serverBuild } from '../../vite.server.config.ts';
import { get, root, start, tmp } from './dist-helpers.ts';

const vite = async (mode: string, plugin: Plugin) => {
  const outDir = tmp('build');
  await build({
    root,
    configFile: path.join(root, 'vite.config.ts'),
    mode,
    logLevel: 'silent',
    build: { outDir, emptyOutDir: true },
    plugins: [plugin],
  });
  return outDir;
};
const filesIn = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'));

// The test runner's NODE_ENV would build React for development.
beforeAll(() => void vi.stubEnv('NODE_ENV', 'production'));

const marker = ['planted', 'fake', 'marker'].join('-');
const plantedImport: Plugin = {
  name: 'planted-import',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/app/main.tsx')) return `import '../ui/fake/index.tsx';\n${code}`;
  },
};
const testFake: Plugin = {
  name: 'test-fake',
  enforce: 'pre',
  transform(code, id) {
    if (id.endsWith('/src/ui/fake/index.tsx')) return code.replace('<>{children}</>', `<>{'${marker}'}</>`);
  },
};

describe('the fake port', () => {
  it('makes a release build fail', async () => {
    await expect(vite('production', plantedImport)).rejects.toThrow(/Fake data must not ship/);
  });

  it('makes it fail as a file named by `new URL` too', async () => {
    const plantedUrl: Plugin = {
      name: 'planted-url',
      enforce: 'pre',
      transform(code, id) {
        if (!id.endsWith('/src/app/main.tsx')) return;
        return `${code}\nconsole.log(new URL('../ui/fake/data.ts', import.meta.url).href);`;
      },
    };
    await expect(vite('production', plantedUrl)).rejects.toThrow(/Fake data must not ship/);
  });

  it('comes with the licence of the font', async () => {
    const outDir = await vite('production', { name: 'as-it-is' });
    const licence = readFileSync(path.join(outDir, 'licences/atkinson-hyperlegible-next.txt'), 'utf8');
    expect(licence).toContain('SIL OPEN FONT LICENSE');
  });

  it('is in the e2e build', async () => {
    const outDir = await vite('e2e', testFake);
    const code = filesIn(outDir)
      .filter((file) => file.endsWith('.js'))
      .map((file) => readFileSync(path.join(outDir, file), 'utf8'));
    expect(code.join('\n')).toContain(marker);
  });
});

describe('the precache', () => {
  it('lists every file of the build except the worker, a .wasm included', async () => {
    const outDir = await vite('production', {
      name: 'test-wasm',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'assets/test.wasm',
          source: new Uint8Array([0, 97, 115, 109]),
        });
      },
    });
    const worker = readFileSync(path.join(outDir, 'sw.js'), 'utf8');
    const entries = [...worker.matchAll(/\{url:"([^"]+)",revision:([^,}]+)(?:,integrity:"([^"]+)")?\}/g)].map(
      ([, url, revision, integrity]) => ({ url: url!, revision: JSON.parse(revision!), integrity }),
    );
    const files = filesIn(outDir).filter((file) => file !== 'sw.js');
    expect(files).toContain('assets/test.wasm');
    expect([...new Set(entries.map((entry) => entry.url))].sort()).toEqual(files.sort());

    // Every file is checked when it installs. The plugin lists the manifest a
    // second time, without a hash; the worker takes the first entry.
    const read = (file: string) => readFileSync(path.join(outDir, file));
    for (const file of files) {
      const first = entries.find((entry) => entry.url === file)!;
      const sum = createHash('sha384').update(read(file)).digest('base64');
      expect(first.integrity, file).toBe(`sha384-${sum}`);
    }
    // Changed headers give index.html a new revision, so phones fetch it again.
    const headers = readFileSync(path.join(root, 'tools/build/headers.json'));
    const revision = createHash('md5').update(read('index.html')).update(headers).digest('hex');
    expect(entries.find((entry) => entry.url === 'index.html')!.revision).toBe(revision);
  });
});

describe('server build', () => {
  it('puts pg into one file that runs', async () => {
    const outDir = tmp('server');
    const config = serverBuild(path.join(root, 'tools/build/fixtures/pg-entry.ts'), 'pg.mjs', outDir);
    const builder = await (await import('vite')).createBuilder(config);
    await builder.buildApp();
    expect(readdirSync(outDir)).toEqual(['pg.mjs']);
    // The folder is outside the repository, so there is no node_modules to fall back on.
    expect(existsSync(path.join(outDir, 'node_modules'))).toBe(false);
    const server = await start(path.join(outDir, 'pg.mjs'));
    try {
      const reply = await get(server.socket, '/');
      expect(JSON.parse(reply.body)).toEqual({ query: 'function', pooled: 0 });
    } finally {
      await server.stop();
    }
  });
});
