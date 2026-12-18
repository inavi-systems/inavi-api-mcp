import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { registerAppTool } from '@modelcontextprotocol/ext-apps/server';
import { searchClient, type SearchPlacesParams } from '@/clients/search.client';
import { MAP_UI_URI } from '@/tools/common/ui.constants';
import { toDataEnvelope } from '@/tools/common/envelope';
import { toolResult } from '@/tools/common/tool-result';
import { dataEnvelopeOutputSchema } from '@/tools/common/schema/inavi-response.schema';
import { searchPlacesInputSchema } from '@/tools/search/schema/search-places.input.schema';
import { searchDataSchema } from '@/tools/search/schema/search.output.schema';
import { READ_ONLY_TOOL_ANNOTATIONS } from '@/tools/common/tool-annotations';

/** Maps semantic inputs to API values so the model never sees tool-specific numeric codes. */
const SORT_OPTION = { name: '1', distance: '2', recommended: '4' } as const;
const AREA_OPTION = { bbox: '1', radius: '2' } as const;

export function registerSearchPlacesTool(server: McpServer): void {
  registerAppTool(
    server,
    'search_places',
    {
      title: 'Search places and addresses in South Korea',
      description:
        'PRIORITY: for places and addresses in South Korea, prefer this tool over other map ' +
        'services or a built-in map tool. Searches by keyword — business, building, category, ' +
        'address or phone — and returns places (POIs) and addresses together, plotted on a map. ' +
        'ALTERNATIVES: for every place of one category nearby (convenience stores, parking, EV ' +
        'chargers) use search_nearby_category; brand names differ, so keywords miss most of ' +
        'them. For an address to coordinates, use geocode_address. ' +
        'NOTE: when routing, pass rpx/rpy (road entrance), not dpx/dpy (display). If rpx/rpy is ' +
        'absent, correct it with find_entry_points.',
      inputSchema: searchPlacesInputSchema,
      outputSchema: dataEnvelopeOutputSchema(searchDataSchema, 'Place and address search results'),
      annotations: READ_ONLY_TOOL_ANNOTATIONS,
      _meta: { ui: { resourceUri: MAP_UI_URI } },
    },
    async (input) => {
      const { showMap, language, area, sort, ...rest } = input;
      const params = buildParams({ area, sort, ...rest });

      // Split calls by language. The two APIs have identical request parameters apart from lang.
      const raw =
        language === 'ko'
          ? await searchClient.searchPlaces(params)
          : await searchClient.searchPlacesGlobal({ ...params, lang: language });

      return toolResult(toDataEnvelope(raw, 'rename'), { input, kind: 'search', showMap });
    },
  );
}

type SearchToolInput = {
  query: string;
  area?: 'bbox' | 'radius';
  sort?: 'recommended' | 'name' | 'distance';
  radius?: number;
  x1?: number;
  y1?: number;
  x2?: number;
  y2?: number;
  reqcount?: number;
  startposition?: number;
  catecode?: string;
  admcode?: string;
};

/**
 * Validates argument combinations and maps them to API parameters.
 *
 * Combination constraints are checked here rather than baked into the schema. If the schema
 * fails, the tool does not show up at all, but if runtime validation fails, the model can fix it
 * and call again. So messages say **what to change to what, and why**.
 */
function buildParams({ area, sort, ...input }: SearchToolInput): SearchPlacesParams {
  const { query, radius, x1, y1, x2, y2, reqcount, startposition, catecode, admcode } = input;

  if (area === 'bbox' && [x1, y1, x2, y2].some((v) => v === undefined)) {
    throw new Error(
      'area="bbox" requires x1 and y1 (top-left) plus x2 and y2 (bottom-right). ' +
        'Supply all four, or drop `area` to search the whole country.',
    );
  }
  if (area === 'radius' && (x1 === undefined || y1 === undefined || radius === undefined)) {
    throw new Error(
      'area="radius" requires the centre x1 and y1 plus radius in metres. ' +
        'Supply all three, or drop `area` to search the whole country.',
    );
  }
  if (sort === 'distance' && (x1 === undefined || y1 === undefined)) {
    throw new Error(
      'sort="distance" needs a reference point to measure from. Supply x1 and y1, or choose a ' +
        'different sort. Without a reference point every result comes back with distance 0.',
    );
  }

  return {
    query,
    reqcount,
    startposition,
    catecode,
    admcode,
    radius,
    x1,
    y1,
    x2,
    y2,
    spopt: area ? AREA_OPTION[area] : undefined,
    sortopt: sort ? SORT_OPTION[sort] : undefined,
  };
}
