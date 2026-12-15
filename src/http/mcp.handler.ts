import type { Request, Response } from 'express';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { withToolSchemaDialectStripped } from '@/transport/strip-dialect.transport';

/**
 * `POST /mcp` in stateless mode: a new server and transport per request, no session id, and a
 * JSON response instead of an SSE stream. The API key is already scoped by `AppKeyMiddleware`.
 */
export class McpHandler {
  constructor(private readonly createServer: () => McpServer) {}

  readonly handle = async (request: Request, response: Response): Promise<void> => {
    const server = this.createServer();
    const transport = withToolSchemaDialectStripped(
      new StreamableHTTPServerTransport({
        sessionIdGenerator: undefined,
        enableJsonResponse: true,
      }),
    );
    response.on('close', () => {
      void transport.close();
      void server.close();
    });

    await server.connect(transport);
    await transport.handleRequest(request, response, request.body);
  };
}
