import { defineConfig } from 'tsup';

export default defineConfig([
  // 1. Core library (ESM + .d.ts)
  {
    entry: { 'core/index': 'src/core/index.ts' },
    format: ['esm'],
    dts: true,
    sourcemap: true,
    clean: true,
    target: 'node18',
    splitting: false,
  },
  // 2. CLI binary (ESM with node shebang)
  {
    entry: { cli: 'src/cli/index.ts' },
    format: ['esm'],
    sourcemap: true,
    target: 'node18',
    splitting: false,
    banner: {
      js: '#!/usr/bin/env node',
    },
  },
  // 3. GitHub Action bundle (self-contained CJS bundle with all deps inlined)
  {
    entry: { 'action/index': 'src/action/index.ts' },
    format: ['cjs'],
    sourcemap: false,
    minify: true,
    target: 'node20',
    splitting: false,
    noExternal: [/.*/],
  },
]);
