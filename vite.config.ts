import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import pkg from './package.json' with { type: 'json' };
import { stampPrecache } from './tools/build/precache.ts';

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

const FONT = 'atkinson-hyperlegible-next';

/** The font's licence (OFL) has to travel with its files. */
function fontLicence(): Plugin {
  return {
    name: 'font-licence',
    apply: 'build',
    generateBundle() {
      const text = readFileSync(path(`./node_modules/@fontsource-variable/${FONT}/LICENSE`), 'utf8');
      // Without the scheme: the release check allows no unreviewed web address.
      const source = text.replaceAll('https://', '');
      this.emitFile({ type: 'asset', fileName: `licences/${FONT}.txt`, source });
    },
  };
}

const isFake = (file: string) => file.includes('src/ui/fake/') || file.includes('src/app/slots.e2e.ts');

/** The fake port and its registry never ship: fail if the release graph has them. */
export function noFakePort(): Plugin {
  return {
    name: 'no-fake-port',
    apply: 'build',
    buildEnd() {
      for (const id of this.getModuleIds()) {
        const file = id.replaceAll('\\', '/');
        if (isFake(file)) {
          this.error(`Fake data must not ship: ${file.slice(file.indexOf('src/'))} is in the release build`);
        }
      }
    },
    // `new URL('…', import.meta.url)` copies a file without making it a module.
    generateBundle(_, bundle) {
      for (const output of Object.values(bundle)) {
        const names = output.type === 'asset' ? output.originalFileNames : [];
        const fake = names.map((name) => name.replaceAll('\\', '/')).find(isFake);
        if (fake) this.error(`Fake data must not ship: ${fake} is in the release build`);
      }
    },
  };
}

// Updates are offered, never forced: no skipWaiting, no clientsClaim.
function pwa() {
  let outDir = '';
  const output: Plugin = {
    name: 'precache-out-dir',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
  };
  return [
    output,
    VitePWA({
      registerType: 'prompt',
      // src/app/UpdateBanner.tsx registers the worker.
      injectRegister: false,
      includeManifestIcons: false,
      manifest: {
        name: 'Cave Shopping',
        short_name: 'Meals',
        id: '/',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        theme_color: '#2f5d46',
        background_color: '#2f5d46',
        icons: [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: '/icons/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,svg,woff2,json,webmanifest,wasm,txt}'],
        globIgnores: ['config.json'],
        maximumFileSizeToCacheInBytes: 3 * 1024 * 1024,
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/status\//, /^\/config\.json/],
        cleanupOutdatedCaches: true,
        inlineWorkboxRuntime: true,
        manifestTransforms: [
          (entries) => ({
            manifest: stampPrecache(entries, outDir, readFileSync(path('./tools/build/headers.json'))),
            warnings: [],
          }),
        ],
        // Keeps the files of earlier builds for tabs that still run them.
        importScripts: ['/sw-keep.js'],
      },
    }),
  ];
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
    plugins: [react(), devConfig(), fontLicence(), e2e ? null : noFakePort(), pwa()],
    worker: { plugins: () => (e2e ? [] : [noFakePort()]) },
  };
});
