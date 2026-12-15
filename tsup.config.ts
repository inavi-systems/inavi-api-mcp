import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/server.ts'],
  outDir: 'dist',
  format: ['esm'],
  target: 'node22',
  platform: 'node',
  clean: true,
  sourcemap: true,
  // Strip dev comments from the build. Keep names and only drop whitespace/comments so
  // error stacks stay readable. esbuild keeps dependency license notices (/*! … */).
  esbuildOptions(options) {
    options.minifyWhitespace = true;
  },
  // Bundle the stdio server into one file to keep publishing and execution simple.
  bundle: true,
  splitting: false,
  banner: { js: '#!/usr/bin/env node' },
});
