// Shared by the tests of the built output (*.dist.test.ts).
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { request } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('../../', import.meta.url));
export const tmp = (name: string) => mkdtempSync(path.join(tmpdir(), `caveshop-${name}-`));
export const node = (args: string[], env: Record<string, string> = {}) =>
  execFileSync(process.execPath, args, {
    cwd: root,
    // The test runner's NODE_ENV would build React for development.
    env: { ...process.env, NODE_ENV: 'production', ...env },
    encoding: 'utf8',
  });

const connects = (socket: string) =>
  new Promise<boolean>((resolve) => {
    const connection = connect(socket, () => resolve(true)).on('error', () => resolve(false));
    connection.on('connect', () => connection.end());
  });

/** Runs a server file on a socket until `stop`. */
export async function start(file: string, reuse?: string) {
  // Short, because socket paths have a small limit.
  const socket = reuse ?? path.join(tmp('s'), 'app.sock');
  const child = spawn(process.execPath, [file], {
    env: { ...process.env, APP_SOCKET: socket },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', (chunk) => (output += chunk));
  child.stderr.on('data', (chunk) => (output += chunk));
  const exited = new Promise<number | null>((resolve) => child.on('exit', resolve));
  // A stale socket is there before the server listens, so wait for an answer.
  for (let n = 0; !(existsSync(socket) && (await connects(socket))); n++) {
    if (child.exitCode !== null || n > 500) {
      child.kill();
      throw new Error(`no socket: ${output}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return {
    socket,
    stop: (signal: NodeJS.Signals = 'SIGTERM') => {
      child.kill(signal);
      return exited;
    },
  };
}

export function get(
  socketPath: string,
  urlPath: string,
  headers: Record<string, string> = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    request({ socketPath, path: urlPath, headers }, (response) => {
      let body = '';
      response.on('data', (chunk) => (body += chunk));
      response.on('end', () => resolve({ status: response.statusCode!, body }));
    })
      .on('error', reject)
      .end();
  });
}
