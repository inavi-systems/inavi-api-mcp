import { describe, expect, it } from 'vitest';
import express, { type NextFunction, type Request, type Response } from 'express';
import request from 'supertest';
import { AppKeyContext } from '@/context/app-key.context';
import { AppKeyMiddleware } from '@/http/middleware/app-key.middleware';
import type { AppKeyService } from '@/http/services/app-key.service';

const delay = (milliseconds: number) => new Promise((resolve) => setTimeout(resolve, milliseconds));

/** Stands in for the bearer middleware: the app id comes from a header instead of a token. */
function fakeAuth(incoming: Request, _response: Response, next: NextFunction): void {
  const appId = incoming.header('x-app-id') ?? '';
  incoming.auth = { token: 't', clientId: 'c', scopes: [], extra: { subject: 's', appId } };
  next();
}

function appWith(appKeyContext: AppKeyContext) {
  const appKeyService = {
    resolve: async (appId: string) => {
      await delay(Math.random() * 20);
      return { status: 'found' as const, appKey: `key-of-${appId}` };
    },
  } as unknown as AppKeyService;
  const middleware = new AppKeyMiddleware(appKeyService, appKeyContext, 'https://example.com/m');

  const app = express();
  app.post('/mcp', fakeAuth, middleware.handle, async (_incoming: Request, response: Response) => {
    // Await before reading so that other requests run in between.
    await delay(Math.random() * 20);
    response.json({ appKey: appKeyContext.current() });
  });
  return app;
}

describe('AppKeyMiddleware', () => {
  it('keeps the key in scope across awaits in the next handler, per request', async () => {
    const appKeyContext = new AppKeyContext();
    const app = appWith(appKeyContext);
    const appIds = Array.from({ length: 30 }, (_, index) => String(index));

    const responses = await Promise.all(
      appIds.map((appId) => request(app).post('/mcp').set('x-app-id', appId)),
    );

    expect(responses.map((response) => response.body.appKey)).toEqual(
      appIds.map((appId) => `key-of-${appId}`),
    );
  });

  it('leaves no key behind once the request is done', async () => {
    const appKeyContext = new AppKeyContext();

    await request(appWith(appKeyContext)).post('/mcp').set('x-app-id', '1');

    expect(() => appKeyContext.current()).toThrow();
  });
});
