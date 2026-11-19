import { defineConfig } from 'tsup';

/**
 * Remote (Streamable HTTP) server: every dependency bundled into one file, so the remote-only
 * libraries stay devDependencies and the stdio npm package does not grow.
 */
export default defineConfig({
  entry: { 'http-server': 'src/http-server.ts' },
  outDir: 'dist',
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  // build:server already cleaned dist; cleaning here would delete dist/server.js.
  clean: false,
  sourcemap: false,
  bundle: true,
  splitting: false,
  noExternal: [/.*/],
  // Express and its dependencies are CommonJS and call require() for Node built-ins, which an
  // ESM bundle does not have.
  banner: {
    js: "import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);",
  },
});
