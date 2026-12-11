// Check that the files in the npm tarball match the expected list.
// A stray source map (dist/server.js.map) would ship original comments, and without
// public/ui/map.html the map does not render. Both pass the build, so catch them here.
import { execFileSync } from 'node:child_process';

const EXPECTED = [
  '.env.example',
  'LICENSE',
  'README.md',
  'dist/server.js',
  'package.json',
  'public/ui/map.html',
];

const output = execFileSync('npm', ['pack', '--dry-run', '--json', '--ignore-scripts'], {
  encoding: 'utf-8',
  shell: process.platform === 'win32',
});
const actual = JSON.parse(output)[0].files.map((file) => file.path).sort();

const missing = EXPECTED.filter((path) => !actual.includes(path));
const extra = actual.filter((path) => !EXPECTED.includes(path));

if (missing.length > 0 || extra.length > 0) {
  if (missing.length > 0) process.stderr.write(`Missing files: ${missing.join(', ')}\n`);
  if (extra.length > 0) process.stderr.write(`Unexpected files: ${extra.join(', ')}\n`);
  process.exit(1);
}

process.stderr.write(`npm package: ${actual.length} files checked\n`);
