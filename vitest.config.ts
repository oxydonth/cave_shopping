import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const outside = [...configDefaults.exclude, 'server/tests/**', 'tools/privacy/**', 'tests/e2e/**'];

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify('0.0.0') },
  resolve: {
    alias: { '#slots': path('./src/app/slots.ts') },
  },
  test: {
    projects: [
      {
        extends: true,
        test: {
          name: 'logic',
          environment: 'node',
          include: ['{src,tools,server,deploy}/**/*.test.ts'],
          exclude: [...outside, 'tools/build/**/*.dist.test.ts'],
          // Many weeks in one test: the usual 5 s only fail when the machine is busy.
          testTimeout: 60_000,
        },
      },
      {
        extends: true,
        test: { name: 'ui', environment: 'jsdom', include: ['src/**/*.test.tsx'], exclude: outside },
      },
      { extends: true, test: { name: 'db', environment: 'node', include: ['server/tests/**/*.test.ts'] } },
      {
        extends: true,
        test: {
          name: 'build',
          environment: 'node',
          include: ['tools/build/**/*.dist.test.ts'],
          testTimeout: 120_000,
          hookTimeout: 120_000,
          // These tests build into the same folders.
          fileParallelism: false,
        },
      },
    ],
  },
});
