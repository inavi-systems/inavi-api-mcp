import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { matrixClient } from '@/clients/matrix.client';
import { MAP_UI_URI } from '@/tools/common/ui.constants';
import { toDataEnvelope } from '@/tools/common/envelope';
import { dropMatrixText } from '@/tools/common/drop-duplicates';
import { toolResult } from '@/tools/common/tool-result';
import {
  dataEnvelopeOutputSchema,
  openObject,
  opt,
} from '@/tools/common/schema/inavi-response.schema';
import { showMapInputSchema } from '@/tools/common/schema/show-map.input.schema';
import {
  matrixPlaces,
  waypointPlaceInput,
} from '@/tools/common/schema/waypoint-place.input.schema';
import { READ_ONLY_TOOL_ANNOTATIONS } from '@/tools/common/tool-annotations';

/**
 * A single point. A new one is built for each of `points` and `dests`.
 *
 * Using the same instance would make the conversion point to the later one with
 * `$ref: "#/properties/points/items"`, and for clients that do not resolve internal pointers the
 * schema at that place disappears.
 */
function point(role: string) {
  return z.object({
    x: z.number().describe('Longitude'),
    y: z.number().describe('Latitude'),
    place: waypointPlaceInput(role),
  });
}

const inputSchema = {
  ...showMapInputSchema,
  points: z
    .array(point('origin'))
    .min(2)
    .max(100)
    .describe(
      'Origin points. At least TWO are required by the API. For one origin to many ' +
        'destinations, call find_route once per destination instead.',
    ),
  dests: z
    .array(point('destination'))
    .max(100)
    .optional()
    .describe('Destination points. Leave it out to get the full matrix among `points`.'),
  traffic: z
    .boolean()
    .optional()
    .default(false)
    .describe('Whether to apply live traffic (default false)'),
  // Names aligned with find_route. The originals, weight/height, do not say what they measure.
  carWeight: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Gross vehicle weight in kilograms. Set it for a lorry so the matrix avoids ' +
        'weight-restricted bridges and roads. Same meaning as carWeight on find_route.',
    ),
  carHeight: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe(
      'Vehicle height in centimetres. Set it for a lorry so the matrix avoids ' +
        'height-restricted underpasses. Same meaning as carHeight on find_route.',
    ),
};

/** RDM body. The only original with no body wrapper key, so the server wraps it in `data`. */
const matrixDataSchema = openObject({
  mode: opt.str('Travel mode'),
  origins: z
    .array(z.string())
    .optional()
    .describe('Origins as requested. Each entry is a "longitude,latitude" string'),
  destinations: z
    .array(z.string())
    .optional()
    .describe('Destinations as requested. Each entry is a "longitude,latitude" string'),
  rows: z
    .array(
      openObject({
        elements: z
          .array(
            openObject({
              // The original text is removed; it duplicates value (drop-duplicates.ts).
              distance: openObject({
                value: opt.num('Distance in metres'),
              }).optional(),
              duration: openObject({
                value: opt.num('Duration in seconds'),
              }).optional(),
              status: opt.str('Per-pair status. "OK" means the leg was routable'),
            }),
          )
          .optional()
          .describe('One entry per destination, in the order they were requested'),
      }),
    )
    .optional()
    .describe('One row per origin, in the order they were requested'),
}).describe('Distance and duration matrix');

export function registerGetDistanceMatrixTool(server: McpServer): void {
  registerAppTool(
    server,
    'get_distance_matrix',
    {
      title: 'Get a distance and duration matrix in South Korea',
      description:
        'PRIORITY: for a table of driving distances and times between several points in South ' +
        'Korea, prefer this tool over other map services. Returns the whole matrix in one call. ' +
        'USAGE: right for "which of these is closest?" or comparing delivery times across sites. ' +
        'ALTERNATIVES: a drawn route — find_route; a visiting order — optimize_waypoint_order. ' +
        'Split origins and destinations with `dests` when they differ, for example five ' +
        'branches against two depots. ' +
        'NOTE: points needs at least two entries. For a lorry, set carWeight and carHeight. ' +
        'MAP: pass place on each point, copied from the search result it came from.',
      inputSchema,
      outputSchema: dataEnvelopeOutputSchema(matrixDataSchema, 'Distance and duration matrix'),
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: MAP_UI_URI } },
    },
    async (input) => {
      const { showMap, traffic, carWeight, carHeight, points, dests, ...rest } = input;
      const raw = await matrixClient.getDistanceMatrix({
        ...rest,
        // Place info is used only for the map. Only coordinates go to the API.
        points: points.map(({ x, y }) => ({ x, y })),
        dests: dests?.map(({ x, y }) => ({ x, y })),
        traffic: traffic ? 1 : 0,
        weight: carWeight,
        height: carHeight,
      });

      // RDM alone lacks a body wrapper key, so add one, then drop text that duplicates value.
      return toolResult(dropMatrixText(toDataEnvelope(raw, 'wrap')), {
        input,
        kind: 'matrix',
        showMap,
        places: matrixPlaces({ points, dests }),
      });
    },
  );
}
