import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppKeyLookupClient } from '@/clients/app-key-lookup.client';
import { FakeServer } from '../http/support/fake-server';

describe('AppKeyLookupClient', () => {
  let lookupServer: FakeServer;
  let client: AppKeyLookupClient;

  beforeAll(async () => {
    lookupServer = await FakeServer.start();
    client = new AppKeyLookupClient({
      urlTemplate: `${lookupServer.origin}/lookup/{applicationId}/key`,
      authHeader: 'X-Test-Auth',
      apiKey: 'test-lookup-key',
      timeoutMs: 1000,
    });
  });

  afterAll(() => lookupServer.stop());

  it('sends the app id in the path, sub in the query and the key in the configured header', async () => {
    lookupServer.reply = (_request, response) => {
      response.json({ success: true, data: { appId: 353, appKey: 'app-key-353' } });
    };

    await expect(client.findAppKey('353', 'subject-1')).resolves.toEqual({
      status: 'found',
      appKey: 'app-key-353',
    });
    const recorded = lookupServer.requests.at(-1);
    expect(recorded?.path).toBe('/lookup/353/key');
    expect(recorded?.query).toEqual({ sub: 'subject-1' });
    expect(recorded?.headers['x-test-auth']).toBe('test-lookup-key');
  });

  it('maps 404 to not-found', async () => {
    lookupServer.reply = (_request, response) => {
      response.status(404).json({ success: false, code: '0008' });
    };

    await expect(client.findAppKey('1', 's')).resolves.toEqual({ status: 'not-found' });
  });

  it('maps 403 to suspended by the status alone', async () => {
    lookupServer.reply = (_request, response) => {
      response.status(403).send('not json');
    };

    await expect(client.findAppKey('1', 's')).resolves.toEqual({ status: 'suspended' });
  });

  it.each([401, 503, 500])('maps HTTP %i to failed', async (status) => {
    lookupServer.reply = (_request, response) => {
      response.status(status).json({ success: false });
    };

    await expect(client.findAppKey('1', 's')).resolves.toEqual({
      status: 'failed',
      reason: `HTTP ${status}`,
    });
  });

  it('maps a 200 without an app key to failed', async () => {
    lookupServer.reply = (_request, response) => {
      response.json({ success: true, data: {} });
    };

    await expect(client.findAppKey('1', 's')).resolves.toMatchObject({ status: 'failed' });
  });

  it('maps a timeout to failed', async () => {
    lookupServer.reply = async (_request, response) => {
      await new Promise((resolve) => setTimeout(resolve, 1500));
      response.json({ data: { appKey: 'late' } });
    };

    await expect(client.findAppKey('1', 's')).resolves.toEqual({
      status: 'failed',
      reason: 'TimeoutError',
    });
  });

  it('maps a refused connection to failed', async () => {
    const offline = new AppKeyLookupClient({
      urlTemplate: 'http://127.0.0.1:1/lookup/{applicationId}',
      authHeader: 'X-Test-Auth',
      apiKey: 'k',
    });

    await expect(offline.findAppKey('1', 's')).resolves.toMatchObject({ status: 'failed' });
  });
});
