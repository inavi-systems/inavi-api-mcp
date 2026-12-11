import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import type { Express } from 'express';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { loadHttpConfig } from '@/config/env.config';
import { createHttpApp } from '@/http/app';
import { SUSPENDED_APP_MESSAGE } from '@/http/middleware/app-key.middleware';
import { FakeServer } from './support/fake-server';
import { TEST_ISSUER, TEST_RESOURCE, TokenFactory } from './support/token-factory';

const METADATA_URL = 'https://mcp.example.com/.well-known/oauth-protected-resource/mcp';
const MCP_HEADERS = { Accept: 'application/json, text/event-stream' };
const INITIALIZE = {
  jsonrpc: '2.0',
  id: 1,
  method: 'initialize',
  params: {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'test', version: '1.0.0' },
  },
};
const TOOL_CALL = {
  jsonrpc: '2.0',
  id: 'call-7',
  method: 'tools/call',
  params: { name: 'get_map_config', arguments: {} },
};

describe('remote MCP endpoint', () => {
  let tokens: TokenFactory;
  let lookupServer: FakeServer;
  let app: Express;
  /** App ids the fake lookup answers 403 for. */
  const suspendedAppIds = new Set<string>();

  beforeAll(async () => {
    tokens = await TokenFactory.create();
    lookupServer = await FakeServer.start();
    const config = loadHttpConfig({
      MCP_PUBLIC_URL: TEST_RESOURCE,
      OAUTH_ISSUER: TEST_ISSUER,
      APP_KEY_LOOKUP_URL: `${lookupServer.origin}/apps/{applicationId}/key`,
      APP_KEY_LOOKUP_AUTH_HEADER: 'X-Test-Auth',
      APP_KEY_LOOKUP_API_KEY: 'test-lookup-key',
      APP_KEY_CACHE_SECONDS: '0',
    });
    app = createHttpApp(config, { keySet: tokens.keySet });
  });

  afterAll(() => lookupServer.stop());

  beforeEach(() => {
    suspendedAppIds.clear();
    // Each app id gets its own key; a short random delay makes concurrent requests interleave.
    lookupServer.reply = async (incoming, response) => {
      const appId = incoming.path.split('/')[2] ?? '';
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 20));
      if (appId === 'gone') {
        response.status(404).json({ success: false, code: '0008' });
      } else if (appId === 'paused' || suspendedAppIds.has(appId)) {
        response.status(403).json({ success: false });
      } else if (appId === 'down') {
        response.status(503).json({ success: false, code: '0009' });
      } else {
        response.json({ success: true, data: { appId, appKey: `key-of-${appId}` } });
      }
    };
  });

  describe('authorization', () => {
    it('answers 401 with resource_metadata and scope when there is no token', async () => {
      const response = await request(app).post('/mcp').set(MCP_HEADERS).send(INITIALIZE);

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toContain(`resource_metadata="${METADATA_URL}"`);
      expect(response.headers['www-authenticate']).toContain('scope="mcp"');
      expect(response.headers['access-control-expose-headers']).toContain('WWW-Authenticate');
    });

    it('answers 401 invalid_token for a token for another resource', async () => {
      const token = await tokens.sign({ claims: { aud: 'https://other.example.com/mcp' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send(INITIALIZE);

      expect(response.status).toBe(401);
      expect(response.headers['www-authenticate']).toContain('error="invalid_token"');
      expect(JSON.stringify(response.body)).not.toContain(token);
    });

    it('answers 403 insufficient_scope without the mcp scope', async () => {
      const token = await tokens.sign({ claims: { scope: 'openid' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send(INITIALIZE);

      expect(response.status).toBe(403);
    });

    it('answers 401 invalid_token with a challenge when the app is no longer available', async () => {
      const token = await tokens.sign({ claims: { app_id: 'gone' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send(INITIALIZE);

      expect(response.status).toBe(401);
      expect(response.body).toMatchObject({ error: 'invalid_token' });
      expect(response.headers['www-authenticate']).toContain(`resource_metadata="${METADATA_URL}"`);
    });

    it('answers a tools/call for a suspended app with a tool error for the model', async () => {
      const token = await tokens.sign({ claims: { app_id: 'paused' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send(TOOL_CALL);

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('application/json');
      expect(response.body).toEqual({
        jsonrpc: '2.0',
        id: 'call-7',
        result: { content: [{ type: 'text', text: SUSPENDED_APP_MESSAGE }], isError: true },
      });
    });

    it('serves initialize for a suspended app as usual', async () => {
      const token = await tokens.sign({ claims: { app_id: 'paused' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send(INITIALIZE);

      expect(response.status).toBe(200);
      expect(response.body).toMatchObject({ jsonrpc: '2.0', id: 1, result: { serverInfo: {} } });
    });

    it('serves tools/list for a suspended app as usual', async () => {
      const token = await tokens.sign({ claims: { app_id: 'paused' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });

      expect(response.status).toBe(200);
      expect(response.body.result.tools.length).toBeGreaterThan(0);
    });

    it('answers a tools/call inside a batch for a suspended app with the same tool error', async () => {
      const token = await tokens.sign({ claims: { app_id: 'paused' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send([TOOL_CALL]);

      expect(response.status).toBe(200);
      // The transport may answer a one-message batch with the bare response.
      expect([response.body].flat()).toEqual([
        {
          jsonrpc: '2.0',
          id: 'call-7',
          result: { content: [{ type: 'text', text: SUSPENDED_APP_MESSAGE }], isError: true },
        },
      ]);
    });

    it.each([
      ['a tools/call notification without an id', { ...TOOL_CALL, id: undefined }],
      ['a body that is not JSON', 'tools/call'],
    ])('never answers 401 to %s for a suspended app', async (_name, body) => {
      const token = await tokens.sign({ claims: { app_id: 'paused' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .set('Content-Type', typeof body === 'string' ? 'text/plain' : 'application/json')
        .auth(token, { type: 'bearer' })
        .send(body);

      expect(response.status).not.toBe(401);
      expect(response.headers['www-authenticate']).toBeUndefined();
    });

    it('answers 503 when the app key lookup fails', async () => {
      vi.spyOn(process.stderr, 'write').mockReturnValue(true);
      const token = await tokens.sign({ claims: { app_id: 'down' } });

      const response = await request(app)
        .post('/mcp')
        .set(MCP_HEADERS)
        .auth(token, { type: 'bearer' })
        .send(INITIALIZE);

      expect(response.status).toBe(503);
      vi.restoreAllMocks();
    });
  });

  describe('routes', () => {
    it('serves the protected resource metadata', async () => {
      const response = await request(app).get('/.well-known/oauth-protected-resource/mcp');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        resource: TEST_RESOURCE,
        authorization_servers: [TEST_ISSUER],
        scopes_supported: ['mcp'],
        bearer_methods_supported: ['header'],
      });
    });

    it('serves the health check', async () => {
      const response = await request(app).get('/healthz');

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ status: 'ok' });
    });

    it.each(['get', 'delete'] as const)('answers 405 to %s /mcp (stateless)', async (method) => {
      const response = await request(app)[method]('/mcp');

      expect(response.status).toBe(405);
      expect(response.headers.allow).toBe('POST');
    });

    it('answers 404 in JSON elsewhere', async () => {
      const response = await request(app).get('/anything');

      expect(response.status).toBe(404);
      expect(response.body).toEqual({ error: 'not_found' });
    });

    it('rejects an unknown Host header (DNS rebinding protection)', async () => {
      const response = await request(app).get('/healthz').set('Host', 'attacker.example.net');

      expect(response.status).toBe(403);
    });
  });

  describe('MCP over HTTP', () => {
    let server: Server;
    let endpoint: URL;

    beforeAll(async () => {
      server = await new Promise<Server>((resolve) => {
        const listening = app.listen(0, '127.0.0.1', () => resolve(listening));
      });
      endpoint = new URL(`http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`);
    });

    afterAll(async () => {
      server.closeAllConnections();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    });

    async function connect(appId: string): Promise<Client> {
      const token = await tokens.sign({ claims: { app_id: appId } });
      const client = new Client({ name: 'test', version: '1.0.0' });
      await client.connect(
        new StreamableHTTPClientTransport(endpoint, {
          requestInit: { headers: { Authorization: `Bearer ${token}` } },
        }),
      );
      return client;
    }

    it('lists tools without the draft-07 $schema tag', async () => {
      const client = await connect('353');

      const { tools } = await client.listTools();

      expect(tools.map((tool) => tool.name)).toContain('search_places');
      expect(JSON.stringify(tools)).not.toContain('$schema');
      await client.close();
    });

    it('calls a tool with the API key of the app the token selected', async () => {
      const client = await connect('353');

      const result = await client.callTool({ name: 'get_map_config', arguments: {} });

      expect(result.structuredContent).toMatchObject({ appkey: 'key-of-353' });
      expect(lookupServer.requests.at(-1)?.headers['x-test-auth']).toBe('test-lookup-key');
      await client.close();
    });

    it('surfaces a suspension after connecting as a tool error to the SDK client', async () => {
      const client = await connect('2000');
      suspendedAppIds.add('2000');

      const result = await client.callTool({ name: 'get_map_config', arguments: {} });

      expect(result).toEqual({
        content: [{ type: 'text', text: SUSPENDED_APP_MESSAGE }],
        isError: true,
      });
      await client.close();
    });

    it('lets the SDK client connect and list tools for a suspended app, then fails tool calls', async () => {
      suspendedAppIds.add('2001');
      const client = await connect('2001');

      const { tools } = await client.listTools();
      const result = await client.callTool({ name: 'get_map_config', arguments: {} });

      expect(tools.length).toBeGreaterThan(0);
      expect(result).toEqual({
        content: [{ type: 'text', text: SUSPENDED_APP_MESSAGE }],
        isError: true,
      });
      await client.close();
    });

    it('never mixes API keys between concurrent requests', async () => {
      const appIds = Array.from({ length: 20 }, (_, index) => String(1000 + index));
      const clients = await Promise.all(appIds.map(connect));

      const results = await Promise.all(
        clients.map((client) => client.callTool({ name: 'get_map_config', arguments: {} })),
      );

      expect(results.map((result) => result.structuredContent)).toEqual(
        appIds.map((appId) => expect.objectContaining({ appkey: `key-of-${appId}` })),
      );
      await Promise.all(clients.map((client) => client.close()));
    });
  });
});
