// A second release for the update tests, built for real:
//   node tests/e2e/release/build-variant.mjs <outDir> <name>
// The app sets `window.build` to the name, and a file that only this build has,
// `assets/lazy-<name>.js`, stands for code that is loaded later.
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const [outDir, name] = process.argv.slice(2);
const root = fileURLToPath(new URL('../../../', import.meta.url));

await build({
  root,
  logLevel: 'warn',
  build: { outDir, emptyOutDir: true },
  plugins: [
    {
      name: 'variant',
      enforce: 'pre',
      transform(code, id) {
        if (id.endsWith('/src/app/main.tsx')) return `${code}\nObject.assign(window, { build: '${name}' });\n`;
      },
      generateBundle() {
        const source = `export default '${name}';\n`;
        this.emitFile({ type: 'asset', fileName: `assets/lazy-${name}.js`, source });
      },
    },
  ],
});
