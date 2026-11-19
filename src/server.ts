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
    message: 'MCP 서버가 시작되었습니다',
    name: packageJson.name,
    version: packageJson.version,
    transport: 'stdio',
  });

  const shutdown = async (): Promise<void> => {
    logger.log('info', 'MCP 서버를 종료합니다...');
    await server.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

startServer().catch((error: unknown) => {
  logger.log('error', { message: 'MCP 서버 시작에 실패했습니다', error });
  process.exit(1);
});
