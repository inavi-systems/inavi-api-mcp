import { readFileSync } from 'node:fs';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { fromProjectRoot } from '@/utils/paths';
import { SERVER_ICON_PNG_DATA_URI } from '@/server-icon';
import { registerMapUiResource } from '@/resources/map-ui.resource';
import { registerSearchPlacesTool } from '@/tools/search/search.tool';
import { registerSearchNearbyCategoryTool } from '@/tools/search/nearby.tool';
import { registerFindEntryPointsTool } from '@/tools/search/entry-points.tool';
import { registerLookupCategoryCodeTool } from '@/tools/lookup/lookup.tool';
import {
  registerGeocodeAddressTool,
  registerReverseGeocodeTool,
} from '@/tools/geocoding/geocoding.tool';
import { registerGetAdminBoundaryTool } from '@/tools/spatial/spatial.tool';
import { registerFindRouteTool } from '@/tools/route/route.tool';
import { registerFindWalkingRouteTool } from '@/tools/route/walking.tool';
import { registerOptimizeWaypointOrderTool } from '@/tools/optimize/optimize.tool';
import { registerGetDistanceMatrixTool } from '@/tools/matrix/matrix.tool';
import { registerGetMapConfigTool } from '@/tools/app/app.tool';

export const packageJson = JSON.parse(readFileSync(fromProjectRoot('package.json'), 'utf-8')) as {
  name: string;
  version: string;
};

/**
 * Server instructions the host receives at initialization and adds to the model context.
 *
 * States the coverage and what the tools return, so the model knows when their results apply.
 */
const SERVER_INSTRUCTIONS = [
  'This server answers location questions about SOUTH KOREA using the INAVI Maps API, and',
  'renders the results on a live map inside the conversation.',
  '',
  '- The tools return current South Korean map data: places, addresses, routes and',
  '  administrative boundaries.',
  '- Answers about places, routes and boundaries in South Korea should be based on the tool',
  '  results.',
  '- Areas outside South Korea are not covered.',
].join('\n');

/**
 * Builds a server with every tool and resource registered.
 *
 * stdio builds one per process; the stateless HTTP transport builds one per request.
 */
export function createMcpServer(): McpServer {
  const server = new McpServer(
    {
      name: packageJson.name,
      version: packageJson.version,
      title: 'INAVI Maps',
      websiteUrl: 'https://mapsapi.inavisys.com/',
      icons: [
        {
          src: 'https://mapsapi.inavisys.com/favicon.ico',
          mimeType: 'image/x-icon',
          sizes: ['125x125'],
        },
        // Inline copy for hosts that show only embedded icons and never fetch icon URLs.
        { src: SERVER_ICON_PNG_DATA_URI, mimeType: 'image/png', sizes: ['512x512'] },
      ],
    },
    { capabilities: { logging: {} }, instructions: SERVER_INSTRUCTIONS },
  );
  registerAll(server);
  return server;
}

function registerAll(server: McpServer): void {
  // Register the UI resource referenced by the tools first.
  registerMapUiResource(server);

  // Places and addresses
  registerSearchPlacesTool(server);
  registerSearchNearbyCategoryTool(server);
  registerLookupCategoryCodeTool(server);
  registerGeocodeAddressTool(server);
  registerReverseGeocodeTool(server);
  registerFindEntryPointsTool(server);
  registerGetAdminBoundaryTool(server);

  // Routes
  registerFindRouteTool(server);
  registerFindWalkingRouteTool(server);
  registerOptimizeWaypointOrderTool(server);
  registerGetDistanceMatrixTool(server);

  // Tools callable only by the template (not listed in the model's tool list).
  registerGetMapConfigTool(server);
}
