import type { DataEnvelope, PayloadKind } from '@/tools/common/envelope';
import { encodePolygons, encodeRouteSegments } from '@/tools/common/polyline';
import type { Coord } from '@/tools/common/split-coords';
import type { WaypointPlaces } from '@/tools/common/schema/waypoint-place.input.schema';

/**
 * Assembles a tool response.
 *
 * `content` (string) and `structuredContent` (object) hold **the same thing**. When
 * `outputSchema` is present, SDK v1 requires `structuredContent`; validation only checks
 * pass/fail, so the original goes out unchanged.
 *
 * `_meta` **reaches only the template, not the model context** (measured in Claude Desktop, up
 * to 7,357 coordinates). This cuts conversation load while keeping map quality intact.
 *
 * Some hosts drop `_meta` from the result they hand to the view, so everything the view reads
 * from `_meta` is also put in `structuredContent` (declared in `dataEnvelopeOutputSchema`):
 * `kind`, `showMap`, `places`, `toolInput`, and the split coordinates as encoded polylines
 * (`polyline.ts`).
 * `_meta` keeps the raw arrays as before. `content` stays the plain body: the model does not
 * need any of this.
 */
export interface ToolResultOptions {
  /** What the template should draw. Needed since normalization makes every top-level key `data`. */
  kind: PayloadKind;
  /** Whether to draw or collapse the map. Off by default so interim lookups do not stack maps. */
  showMap: boolean;
  /** Route coordinates removed from the response. The template reinserts and draws them. */
  routeCoords?: Coord[][];
  /** Polygon coordinates removed from the response, in the flattened order of the polygon list. */
  polygonCoords?: Coord[][];
  /**
   * **Which place** each coordinate slot is (origin, via, destination, or a matrix / optimized
   * order point). Comes from the **input**, not the response.
   *
   * The API returns only coordinates, so what the model wrote is passed to the template as is
   * (`waypoint-place.input.schema.ts`). The body is not touched.
   */
  places?: WaypointPlaces;
  /**
   * The validated arguments of this call (schema defaults applied). Sent as `toolInput` in both
   * `structuredContent` and `_meta`.
   *
   * The template re-calls tools with these (area re-search, language, paging, route options) and
   * draws the search radius or box from them. The tool-input notification is not delivered the
   * same way by every host, so the result carries them too. Never put the API key here.
   */
  input?: Record<string, unknown>;
}

export function toolResult(body: DataEnvelope, options: ToolResultOptions) {
  const { kind, showMap, routeCoords, polygonCoords, places, input } = options;

  return {
    // Compact JSON: indentation roughly triples the text the model has to read.
    content: [{ type: 'text' as const, text: JSON.stringify(body) }],
    structuredContent: {
      ...body,
      kind,
      showMap,
      // The same map data as _meta, compressed, for hosts that drop _meta. Never in `content`.
      ...(routeCoords ? { encodedRoute: encodeRouteSegments(routeCoords) } : {}),
      ...(polygonCoords ? { encodedPolygons: encodePolygons(polygonCoords) } : {}),
      ...(places ? { places } : {}),
      ...(input ? { toolInput: input } : {}),
    },
    _meta: {
      kind,
      showMap,
      ...(routeCoords ? { routeCoords } : {}),
      ...(polygonCoords ? { polygonCoords } : {}),
      ...(places ? { places } : {}),
      ...(input ? { toolInput: input } : {}),
    },
  };
}
