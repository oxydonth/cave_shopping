import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import pkg from './package.json' with { type: 'json' };

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

/** In `dev` the config the server would deliver comes from an ignored file. */
function devConfig(): Plugin {
  return {
    name: 'dev-config',
    configureServer(server) {
      server.middlewares.use('/config.json', (_request, response) => {
        try {
          const body = readFileSync(path('./.env.config.json'));
          response.setHeader('content-type', 'application/json');
          response.end(body);
        } catch {
          response.statusCode = 404;
          response.end();
        }
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const e2e = mode === 'e2e';
  return {
    base: '/',
    // No build variables: nothing uses this prefix.
    envPrefix: 'CAVE_UNUSED_PREFIX_',
    define: { __APP_VERSION__: JSON.stringify(pkg.version) },
    resolve: { alias: { '#slots': path(e2e ? './src/app/slots.e2e.ts' : './src/app/slots.ts') } },
    build: { assetsInlineLimit: 0, sourcemap: false },
    server: { host: '127.0.0.1' },
    preview: { host: '127.0.0.1' },
    plugins: [react(), devConfig()],
  };
});
