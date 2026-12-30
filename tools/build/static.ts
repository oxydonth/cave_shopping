// Serves the files of one build. Used by the server (server/app) and by the test
// server (serve.mjs); WP5 keeps using it.
import { readFileSync, readdirSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import path from 'node:path';

export interface HeaderRule {
  /** An exact path, or a prefix ending in `*`. */
  match: string;
  headers: Record<string, string>;
}

const types: Record<string, string> = {
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.wasm': 'application/wasm',
  '.webmanifest': 'application/manifest+json',
  '.woff2': 'font/woff2',
};

export function contentType(file: string): string {
  return types[path.extname(file)] ?? 'application/octet-stream';
}

export function readRules(file: string): HeaderRule[] {
  return (JSON.parse(readFileSync(file, 'utf8')) as { rules: HeaderRule[] }).rules;
}

/** All matching rules apply in file order; a later one overrides the same header. */
export function headersFor(rules: HeaderRule[], urlPath: string): Record<string, string> {
  const found = new Map<string, [string, string]>();
  for (const { match, headers } of rules) {
    const applies = match.endsWith('*') ? urlPath.startsWith(match.slice(0, -1)) : urlPath === match;
    if (!applies) continue;
    for (const [name, value] of Object.entries(headers)) found.set(name.toLowerCase(), [name, value]);
  }
  return Object.fromEntries(found.values());
}

/** URL path to file, for every file below `root`. Only these are ever served. */
export function listFiles(root: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const entry of readdirSync(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files.set('/' + path.relative(root, file).split(path.sep).join('/'), file);
  }
  return files;
}

export function send(
  response: ServerResponse,
  status: number,
  headers: Record<string, string>,
  body: string | Buffer,
): void {
  response.writeHead(status, { ...headers, 'Content-Length': Buffer.byteLength(body) });
  response.end(response.req.method === 'HEAD' ? undefined : body);
}

export function requestPath(request: IncomingMessage): string | null {
  try {
    return decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    return null;
  }
}

export interface StaticOptions {
  files: Map<string, string>;
  rules: HeaderRule[];
  /** The body of /config.json. */
  config: { format: 1; release: string };
}

export function createStaticHandler({ files, rules, config }: StaticOptions) {
  const configBody = JSON.stringify(config);

  return (request: IncomingMessage, response: ServerResponse): void => {
    const urlPath = requestPath(request);
    const headers = headersFor(rules, urlPath ?? '/');
    const reads = request.method === 'GET' || request.method === 'HEAD';

    if (reads && urlPath === '/config.json') {
      return send(response, 200, { ...headers, 'Content-Type': contentType(urlPath) }, configBody);
    }
    const file = reads && urlPath !== null ? files.get(urlPath === '/' ? '/index.html' : urlPath) : undefined;
    if (file !== undefined) {
      let body: Buffer | undefined;
      try {
        body = readFileSync(file);
      } catch {
        // Gone since the list was read.
      }
      if (body) return send(response, 200, { ...headers, 'Content-Type': contentType(file) }, body);
    }
    // A missing file must not be remembered for a year.
    send(
      response,
      404,
      { ...headers, 'Cache-Control': 'no-store', 'Content-Type': 'text/plain; charset=utf-8' },
      'Not found\n',
    );
  };
}
