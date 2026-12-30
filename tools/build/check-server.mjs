// Checks the headers, types, config shape and 404s of a running server.
//   node tools/build/check-server.mjs <url | --socket <path>>
import { readFileSync } from 'node:fs';
import { request } from 'node:http';
import { request as secureRequest } from 'node:https';
import { fileURLToPath } from 'node:url';

const expected = JSON.parse(readFileSync(new URL('./headers.json', import.meta.url), 'utf8')).rules;
const common = expected.find((rule) => rule.match === '/*').headers;

function get(target, path) {
  return new Promise((resolve, reject) => {
    const options = { method: 'GET', path, timeout: 10_000 };
    let send = request;
    if (target.socket) options.socketPath = target.socket;
    else {
      const url = new URL(target.url);
      if (url.protocol === 'https:') send = secureRequest;
      Object.assign(options, { host: url.hostname, port: url.port || undefined });
    }
    const call = send(options, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () =>
        resolve({
          status: response.statusCode,
          headers: response.headers,
          body: Buffer.concat(chunks).toString(),
        }),
      );
    });
    call.on('timeout', () => call.destroy(new Error('timeout')));
    call.on('error', reject);
    call.end();
  });
}

/** What is wrong with the server; an empty list means it passes. */
export async function checkServer(target) {
  const problems = [];
  async function expect(path, { status = 200, type, cache }) {
    const response = await get(target, path);
    const wrong = (what) => problems.push(`${path}: ${what}`);
    if (response.status !== status) wrong(`status ${response.status}, not ${status}`);
    for (const [name, value] of Object.entries(common)) {
      if (response.headers[name.toLowerCase()] !== value) wrong(`header ${name} is missing or different`);
    }
    if (type && !response.headers['content-type']?.startsWith(type)) wrong(`type is not ${type}`);
    if (cache && response.headers['cache-control'] !== cache) wrong(`Cache-Control is not "${cache}"`);
    return response;
  }

  const page = await expect('/', { type: 'text/html', cache: 'no-cache' });
  await expect('/index.html', { type: 'text/html', cache: 'no-cache' });
  await expect('/sw.js', { type: 'text/javascript', cache: 'no-cache' });
  await expect('/sw-keep.js', { type: 'text/javascript', cache: 'no-cache' });
  await expect('/manifest.webmanifest', { type: 'application/manifest+json', cache: 'no-cache' });
  const assets = [...page.body.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((match) => match[1]);
  if (assets.length === 0) problems.push('/: names no asset');
  for (const asset of assets) {
    const type = asset.endsWith('.css') ? 'text/css' : 'text/javascript';
    await expect(asset, { type, cache: 'public, max-age=31536000, immutable' });
  }

  const config = await expect('/config.json', { type: 'application/json', cache: 'no-store' });
  try {
    const { format, release } = JSON.parse(config.body);
    if (format !== 1 || typeof release !== 'string') problems.push('/config.json: wrong shape');
  } catch {
    problems.push('/config.json: not JSON');
  }

  for (const path of [
    '/nothing',
    '/assets/nothing.js',
    '/release.json',
    '/headers.json',
    '/server/main.mjs',
    '/../release.json',
    '/%2e%2e/release.json',
    '/..%2frelease.json',
  ]) {
    await expect(path, { status: 404 });
  }
  return problems;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [first, second] = process.argv.slice(2);
  if (!first || (first === '--socket' && !second)) {
    console.error('usage: check-server.mjs <url | --socket <path>>');
    process.exit(2);
  }
  const problems = await checkServer(first === '--socket' ? { socket: second } : { url: first });
  for (const problem of problems) console.error(problem);
  console.log(problems.length === 0 ? 'server: pass' : `server: ${problems.length} problem(s)`);
  process.exit(problems.length === 0 ? 0 : 1);
}
