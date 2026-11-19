import { createServer } from 'node:http';
import { loadHttpConfig } from '@/config/env.config';
import { packageJson } from '@/create-server';
import { createHttpApp } from '@/http/app';
import { logger } from '@/utils/logger';

/*
 * Remote entry point: Streamable HTTP, protected by OAuth.
 *
 * The logger is never bound to an MCP server here (each request has its own short-lived one), so
 * every log line goes to stderr, where the process supervisor collects it.
 */
function startServer(): void {
  const config = loadHttpConfig();
  const httpServer = createServer(createHttpApp(config));

  httpServer.on('error', (error) => {
    logger.log('error', { message: 'HTTP server failed', error });
    process.exit(1);
  });

  httpServer.listen({ port: config.server.port, host: config.server.host }, () => {
    logger.log('info', {
      message: 'MCP server started',
      name: packageJson.name,
      version: packageJson.version,
      transport: 'streamable-http',
      resource: config.resourceUrl.href,
      authorizationServer: config.oauth.issuer,
      listen: `${config.server.host}:${config.server.port}`,
    });
  });

  const shutdown = (): void => {
    logger.log('info', 'MCP server shutting down');
    httpServer.close(() => process.exit(0));
    // Requests are short JSON calls; idle keep-alive sockets would otherwise hold close() open.
    httpServer.closeIdleConnections();
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

try {
  startServer();
} catch (error) {
  logger.log('error', { message: 'MCP server failed to start', error });
  process.exit(1);
}
