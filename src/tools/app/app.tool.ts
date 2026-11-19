import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { config } from '@/config/env.config';
import { appKeyContext } from '@/context/app-key.context';
import { mapConfigOutputSchema } from '@/tools/app/schema/map-config.output.schema';

/**
 * Template-only tool.
 *
 * With `visibility: ["app"]`, the host filters it out of the model's tool list. Only the template
 * can call it via `app.callServerTool()`.
 *
 * This tool exists for two reasons.
 * 1. Keeps the app key out of the template HTML. If the key were substituted in on
 *    `resources/read`, anyone reading the resource would see it.
 * 2. Opens a channel for the template to call server tools. Actions such as re-searching the
 *    visible area or looking up the address of a clicked point need it to bypass the model.
 *
 * The key cannot be removed from browser memory too, since the SDK must send it with requests.
 * The goal is that it **does not stay in template code or conversation history**.
 */
export function registerGetMapConfigTool(server: McpServer): void {
  registerAppTool(
    server,
    'get_map_config',
    {
      title: 'Get map configuration',
      description:
        'Internal to the map template. Returns the values needed to load the INAVI Maps Web SDK. ' +
        'There is nothing here to show in the conversation.',
      inputSchema: {},
      outputSchema: mapConfigOutputSchema,
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      _meta: { ui: { visibility: ['app'] } },
    },
    () => {
      const mapConfig = {
        baseUrl: config.inavi.baseUrl,
        appkey: appKeyContext.current(),
      };
      return {
        // Also put the same value in content, for hosts that filter out structuredContent.
        content: [{ type: 'text', text: JSON.stringify(mapConfig) }],
        structuredContent: mapConfig,
      };
    },
  );
}
