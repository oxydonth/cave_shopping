import type { IncomingMessage, ServerResponse } from 'node:http';

export function serve(options: {
  dir: string;
  port?: number;
  override?: (request: IncomingMessage, response: ServerResponse) => boolean;
}): Promise<{ port: number; url: string; close(): Promise<void> }>;
