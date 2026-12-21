import cors from 'cors';
import type { Express } from 'express';
import { createRemoteJWKSet, type JWTVerifyGetKey } from 'jose';
import { LRUCache } from 'lru-cache';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { createMcpExpressApp } from '@modelcontextprotocol/sdk/server/express.js';
import { allowedMethods } from '@modelcontextprotocol/sdk/server/auth/middleware/allowedMethods.js';
import { metadataHandler } from '@modelcontextprotocol/sdk/server/auth/handlers/metadata.js';
import { AppKeyLookupClient } from '@/clients/app-key-lookup.client';
import { WebhookAlertClient } from '@/clients/webhook-alert.client';
import type { HttpConfig } from '@/config/env.config';
import { appKeyContext } from '@/context/app-key.context';
import { createMcpServer } from '@/create-server';
import { appsChallengeHandler } from '@/http/apps-challenge.handler';
import { healthHandler } from '@/http/health.handler';
import { APPS_CHALLENGE_PATH, HEALTH_PATH } from '@/http/http.constants';
import { McpHandler } from '@/http/mcp.handler';
import { AppKeyMiddleware } from '@/http/middleware/app-key.middleware';
import { bearerAuthMiddleware } from '@/http/middleware/bearer-auth.middleware';
import { ErrorMiddleware, notFoundHandler } from '@/http/middleware/error.middleware';
import { AccessTokenVerifier } from '@/http/oauth/access-token.verifier';
import { ProtectedResourceMetadata } from '@/http/oauth/protected-resource-metadata';
import { AlertService } from '@/http/services/alert.service';
import { AppKeyService, type AppKeyCache } from '@/http/services/app-key.service';

/** Replaceable collaborators, for tests. Production uses the defaults. */
export interface HttpAppOverrides {
  keySet?: JWTVerifyGetKey;
  createServer?: () => McpServer;
}

/**
 * Host names the server answers to. The SDK app rejects other `Host` headers to block DNS
 * rebinding; behind a reverse proxy the public host name arrives, and local checks use loopback.
 */
function allowedHostsOf(resourceUrl: URL): string[] {
  return [...new Set([resourceUrl.hostname, 'localhost', '127.0.0.1', '[::1]'])];
}

export interface AppKeyCacheOptions {
  /** 0 disables the cache. */
  lifetimeSeconds: number;
  maxEntries: number;
  /** Clock in milliseconds, for tests. Defaults to `performance.now()`. */
  now?: () => number;
}

/** Builds the bounded app key cache, or none when the lifetime is 0. */
export function createAppKeyCache(options: AppKeyCacheOptions): AppKeyCache | undefined {
  // lru-cache treats ttl 0 as "never expires", so a zero lifetime means no cache at all.
  if (options.lifetimeSeconds <= 0) {
    return undefined;
  }
  return new LRUCache({
    max: options.maxEntries,
    ttl: options.lifetimeSeconds * 1000,
    // An injected clock is read on every check; the default one is cached for 1 ms.
    ...(options.now ? { perf: { now: options.now }, ttlResolution: 0 } : {}),
  });
}

/**
 * Composition root of the remote transport: builds every collaborator, passes it in through
 * constructors, and maps routes in the order requests flow through them.
 */
export function createHttpApp(config: HttpConfig, overrides: HttpAppOverrides = {}): Express {
  const metadata = new ProtectedResourceMetadata(config.resourceUrl, config.oauth.issuer);
  const alertService = new AlertService({
    environment: config.alert.environment,
    webhook: config.alert.webhookUrl ? new WebhookAlertClient(config.alert.webhookUrl) : undefined,
  });
  const accessTokenVerifier = new AccessTokenVerifier(
    {
      issuer: config.oauth.issuer,
      audience: config.resourceUrl,
      keySet: overrides.keySet ?? createRemoteJWKSet(config.oauth.jwksUrl),
    },
    alertService,
  );
  const appKeyService = new AppKeyService(
    new AppKeyLookupClient({
      urlTemplate: config.appKeyLookup.urlTemplate,
      authHeader: config.appKeyLookup.authHeader,
      apiKey: config.appKeyLookup.apiKey,
    }),
    alertService,
    createAppKeyCache({
      lifetimeSeconds: config.appKeyLookup.cacheSeconds,
      maxEntries: config.appKeyLookup.cacheMaxEntries,
    }),
  );
  const appKeyMiddleware = new AppKeyMiddleware(appKeyService, appKeyContext, metadata.url);
  const mcpHandler = new McpHandler(overrides.createServer ?? createMcpServer);
  const errorMiddleware = new ErrorMiddleware(alertService);

  const mcpPath = config.resourceUrl.pathname;
  const app = createMcpExpressApp({ allowedHosts: allowedHostsOf(config.resourceUrl) });

  // Browser clients (MCP Inspector) must be able to read the challenge. No cookies are used,
  // so allowing every origin gives a page nothing it could not do without CORS.
  app.use(cors({ exposedHeaders: ['WWW-Authenticate'] }));

  app.use(metadata.path, metadataHandler(metadata.document));
  app.get(HEALTH_PATH, healthHandler);
  if (config.appsChallenge) {
    app.get(APPS_CHALLENGE_PATH, appsChallengeHandler(config.appsChallenge));
  }
  app.post(
    mcpPath,
    bearerAuthMiddleware(accessTokenVerifier, metadata),
    appKeyMiddleware.handle,
    mcpHandler.handle,
  );
  // Stateless: there is no session to stream (GET) or end (DELETE).
  app.all(mcpPath, allowedMethods(['POST']));

  app.use(notFoundHandler);
  app.use(errorMiddleware.handle);
  return app;
}
