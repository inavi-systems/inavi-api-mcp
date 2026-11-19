import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { config } from '@/config/env.config';
import { appKeyContext } from '@/context/app-key.context';
import { createMcpServer, packageJson } from '@/create-server';
import { logger } from '@/utils/logger';
import { stripToolSchemaDialect } from '@/utils/schema-dialect';

async function startServer(): Promise<void> {
  // One process serves one user, so every call uses the key from the environment.
  appKeyContext.useDefault(config.inavi.appkey);

  const server = createMcpServer();
  logger.init(server);

  const transport = new StdioServerTransport(process.stdin, process.stdout);

  // 도구 스키마가 서버를 떠나기 전에 draft-07 `$schema` 태그를 제거한다.
  // (이유는 stripToolSchemaDialect의 주석 참고)
  const originalSend = transport.send.bind(transport);
  transport.send = (message): Promise<void> => {
    stripToolSchemaDialect(message);
    return originalSend(message);
  };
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
