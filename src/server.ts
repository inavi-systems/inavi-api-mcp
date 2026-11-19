import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { loadStdioConfig } from '@/config/env.config';
import { appKeyContext } from '@/context/app-key.context';
import { createMcpServer, packageJson } from '@/create-server';
import { withToolSchemaDialectStripped } from '@/transport/strip-dialect.transport';
import { logger } from '@/utils/logger';

async function startServer(): Promise<void> {
  // One process serves one user, so every call uses the key from the environment.
  appKeyContext.useDefault(loadStdioConfig().appKey);

  const server = createMcpServer();
  logger.init(server);

  const transport = withToolSchemaDialectStripped(
    new StdioServerTransport(process.stdin, process.stdout),
  );
  await server.connect(transport);

  logger.log('info', {
    message: 'MCP server started',
    name: packageJson.name,
    version: packageJson.version,
    transport: 'stdio',
  });

  const shutdown = async (): Promise<void> => {
    logger.log('info', 'MCP server shutting down');
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

startServer().catch((error: unknown) => {
  logger.log('error', { message: 'MCP server failed to start', error });
  process.exit(1);
});
