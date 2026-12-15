// Right after npm version bumps package.json ("version" hook), sync server.json.
// The MCP Registry only accepts server.json if its package version exists on npm.
import { readFileSync, writeFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf-8'));
const server = JSON.parse(readFileSync('server.json', 'utf-8'));

server.version = version;
for (const pkg of server.packages ?? []) pkg.version = version;

writeFileSync('server.json', `${JSON.stringify(server, null, 2)}\n`);
process.stderr.write(`server.json version set to ${version}\n`);
