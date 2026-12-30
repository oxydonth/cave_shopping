// Packs the built app and server into release-<version>.tar.gz and its .sha256.
// The same commit and build give identical bytes.
//   node tools/build/release.mjs [--out <folder>] [--app <folder>] [--server <folder>] [--print-version]
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { SERVES_API, STORE_VERSION } from '../../src/sync/store-version.ts';

const root = fileURLToPath(new URL('../../', import.meta.url));
const read = (file) => readFileSync(path.join(root, file), 'utf8');

const { values } = parseArgs({
  options: {
    out: { type: 'string', default: path.join(root, 'release') },
    app: { type: 'string', default: path.join(root, 'dist') },
    server: { type: 'string', default: path.join(root, 'dist-server') },
    'print-version': { type: 'boolean', default: false },
  },
});

const { version } = JSON.parse(read('package.json'));
if (!/^\d+\.\d+\.\d+(-[0-9a-z.-]+)?$/.test(version)) throw new Error('package.json: not a release version');
if (values['print-version']) {
  console.log(version);
  process.exit(0);
}

const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim();
const commit = git('rev-parse', 'HEAD');
const time = git('log', '-1', '--format=%ct');

if (!existsSync(path.join(values.app, 'index.html'))) throw new Error('No app build. Run npm run build.');
if (!existsSync(path.join(values.server, 'main.mjs'))) {
  throw new Error('No server build. Run npm run build:server.');
}

const staging = mkdtempSync(path.join(tmpdir(), 'caveshop-release-'));
try {
  const release = { format: 1, version, commit, storeVersion: STORE_VERSION, api: SERVES_API };
  writeFileSync(path.join(staging, 'release.json'), JSON.stringify(release, null, 2) + '\n');
  cpSync(path.join(root, 'tools/build/headers.json'), path.join(staging, 'headers.json'));
  cpSync(values.app, path.join(staging, 'app'), { recursive: true });
  cpSync(values.server, path.join(staging, 'server'), { recursive: true });
  mkdirSync(path.join(staging, 'migrations'));
  const members = ['release.json', 'headers.json', 'app', 'server', 'migrations'];
  const migrations = path.join(root, 'server/migrations');
  if (existsSync(migrations)) cpSync(migrations, path.join(staging, 'migrations'), { recursive: true });
  if (existsSync(path.join(root, 'deploy'))) {
    cpSync(path.join(root, 'deploy'), path.join(staging, 'deploy'), { recursive: true });
    members.push('deploy');
  }

  const tar = execFileSync(
    'tar',
    [
      '--sort=name',
      '--owner=0',
      '--group=0',
      '--numeric-owner',
      `--mtime=@${time}`,
      // The same modes whatever the umask of the machine.
      '--mode=u+rwX,go+rX,go-w',
      '--format=gnu',
      '-C',
      staging,
      '-cf',
      '-',
      ...members,
    ],
    { maxBuffer: 1 << 30 },
  );
  const archive = execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 1 << 30 });

  const name = `release-${version}.tar.gz`;
  const sum = createHash('sha256').update(archive).digest('hex');
  mkdirSync(values.out, { recursive: true });
  writeFileSync(path.join(values.out, name), archive);
  writeFileSync(path.join(values.out, `${name}.sha256`), `${sum}  ${name}\n`);
  console.log(path.join(values.out, name));
} finally {
  rmSync(staging, { recursive: true, force: true });
}
