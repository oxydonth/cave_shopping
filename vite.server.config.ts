// Each server/<name>/main.ts becomes one file that holds its dependencies:
// server/app gives dist-server/main.mjs, every other folder <name>.mjs.
import { existsSync, readdirSync } from 'node:fs';
import { builtinModules } from 'node:module';
import { fileURLToPath } from 'node:url';
import { defineConfig, type EnvironmentOptions, type InlineConfig } from 'vite';

const path = (p: string) => fileURLToPath(new URL(p, import.meta.url));

// Bundled CommonJS code such as `pg` calls `require`.
const banner = [
  "import { createRequire as __createRequire } from 'node:module';",
  'const require = __createRequire(import.meta.url);',
].join('\n');

function bundle(entry: string, fileName: string, outDir: string): EnvironmentOptions {
  return {
    consumer: 'server',
    resolve: { noExternal: true, conditions: ['node'] },
    build: {
      outDir,
      // The other entries write into the same folder.
      emptyOutDir: false,
      target: 'node22',
      minify: false,
      sourcemap: false,
      rolldownOptions: {
        input: entry,
        platform: 'node',
        external: ['pg-native', /^node:/, ...builtinModules],
        output: { format: 'es', entryFileNames: fileName, banner, codeSplitting: false },
      },
    },
  };
}

/** The config that builds one entry; used by build:server and by its test. */
export function serverBuild(entry: string, fileName: string, outDir: string): InlineConfig {
  return {
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    environments: { ssr: bundle(entry, fileName, outDir) },
    builder: {
      async buildApp(builder) {
        await builder.build(builder.environments.ssr!);
      },
    },
  };
}

const names = readdirSync(path('./server')).filter((name) => existsSync(path(`./server/${name}/main.ts`)));

export default defineConfig({
  publicDir: false,
  environments: Object.fromEntries(
    names.map((name) => [
      `server_${name.replaceAll('-', '_')}`,
      bundle(
        path(`./server/${name}/main.ts`),
        name === 'app' ? 'main.mjs' : `${name}.mjs`,
        path('./dist-server'),
      ),
    ]),
  ),
  builder: {
    async buildApp(builder) {
      for (const [name, environment] of Object.entries(builder.environments)) {
        if (name.startsWith('server_')) await builder.build(environment);
      }
    },
  },
});
