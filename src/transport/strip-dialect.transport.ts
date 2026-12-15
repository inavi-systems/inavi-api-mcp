import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { stripToolSchemaDialect } from '@/utils/schema-dialect';

/**
 * Removes the draft-07 `$schema` tag from tool schemas before they leave the server, on any
 * transport. The reason is in `stripToolSchemaDialect`. stdio and HTTP must behave the same here,
 * so both entry points wrap their transport with this one function.
 */
export function withToolSchemaDialectStripped<T extends Transport>(transport: T): T {
  const originalSend = transport.send.bind(transport);
  transport.send = (message, options): Promise<void> => {
    stripToolSchemaDialect(message);
    return originalSend(message, options);
  };
  return transport;
}
