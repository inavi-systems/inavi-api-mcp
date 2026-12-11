import { existsSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Finds the project root.
 *
 * ESM has no `__dirname`, and this file's `import.meta.url` depends on how it runs
 * (tsx in development: `src/utils/`; tsup bundle: `dist/`).
 * So instead of a fixed relative path, walk up until a `package.json` is found.
 */
function findProjectRoot(): string {
  let current = dirname(fileURLToPath(import.meta.url));

  while (true) {
    if (existsSync(join(current, 'package.json'))) {
      return current;
    }
    const parent = dirname(current);
    if (parent === current) {
      throw new Error('Project root not found (no package.json)');
    }
    current = parent;
  }
}

export const PROJECT_ROOT = findProjectRoot();

/** Resolves a path relative to the project root into an absolute path. */
export function fromProjectRoot(...segments: string[]): string {
  return resolve(PROJECT_ROOT, ...segments);
}
