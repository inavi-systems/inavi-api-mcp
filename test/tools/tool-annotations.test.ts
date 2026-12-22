import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import type { Tool } from '@modelcontextprotocol/sdk/types.js';
import { createMcpServer } from '@/create-server';

/**
 * Every tool must declare its behaviour hints, so hosts and directories can tell it is safe to
 * call. Reads `tools/list` from a fully built server, so a newly registered tool without
 * annotations fails here.
 */
const EXPECTED_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
};

let client: Client;
let tools: Tool[];

beforeAll(async () => {
  const server = createMcpServer();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  await server.connect(serverTransport);

  client = new Client({ name: 'test', version: '1.0.0' });
  await client.connect(clientTransport);
  ({ tools } = await client.listTools());
});

afterAll(async () => {
  await client.close();
});

describe('tool annotations', () => {
  it('lists the registered tools', () => {
    // 11 model-visible tools plus the template-only get_map_config.
    expect(tools.length).toBe(12);
  });

  it('every tool declares all four behaviour hints', () => {
    for (const tool of tools) {
      expect(tool.annotations, tool.name).toMatchObject(EXPECTED_ANNOTATIONS);
    }
  });

  it('every tool repeats its title in the annotations, next to unchanged hints', () => {
    for (const tool of tools) {
      expect(tool.title, tool.name).toBeTruthy();
      expect(tool.annotations, tool.name).toEqual({ title: tool.title, ...EXPECTED_ANNOTATIONS });
    }
  });
});
