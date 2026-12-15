import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';

type LogLevel = 'debug' | 'info' | 'warning' | 'error';

/**
 * Logger using MCP logging notifications.
 *
 * stdout is reserved for JSON-RPC, so never use `console.log`.
 * Before the server connects (or on hosts without logging support), falls back to stderr.
 */
class Logger {
  private server: McpServer | undefined;

  init(server: McpServer): void {
    this.server = server;
  }

  log(level: LogLevel, data: unknown): void {
    const payload = formatData(data);

    if (!this.server) {
      process.stderr.write(`[${new Date().toISOString()}] ${level}: ${JSON.stringify(payload)}\n`);
      return;
    }

    void this.server.server.sendLoggingMessage({ level, data: payload }).catch((error: unknown) => {
      process.stderr.write(`[logger] Failed to send log notification: ${String(error)}\n`);
    });
  }
}

/**
 * `message`/`stack` on Error are non-enumerable, so JSON.stringify yields `{}`.
 * Expands nested Errors into plain objects.
 */
function formatData(data: unknown): unknown {
  if (data instanceof Error) {
    return { error: data.message, name: data.name };
  }
  if (Array.isArray(data)) {
    return data.map(formatData);
  }
  if (data !== null && typeof data === 'object') {
    return Object.fromEntries(Object.entries(data).map(([key, value]) => [key, formatData(value)]));
  }
  return data;
}

export const logger = new Logger();
