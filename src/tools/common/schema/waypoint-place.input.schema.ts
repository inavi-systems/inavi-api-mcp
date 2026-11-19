import { z } from 'zod';

/**
 * Input describing **which place** a route slot (origin, via, destination) is.
 *
 * Route APIs take and return only coordinates. So tapping the map's origin or destination pin
 * had nothing but coordinates to show: a user asked for a route between two named places, and
 * the info window showed `127.11, 37.39`.
 *
 * **The model already knows the names**, because it called `search_places` first to get the
 * coordinates. It copies those values over so they reach the template. No extra calls, and even
 * after reopening the conversation or restarting the host, re-calling only the route lets the
 * model refill them from history.
 *
 * **Unrelated to the response**: received as input and sent only to the template via `_meta`.
 * The iNavi body is unchanged.
 *
 * ⚠️ **Call it anew for each slot.** If the same zod instance is used in two slots, the
 * conversion expands only one and points to the rest with `$ref`; for clients that do not
 * resolve internal pointers, the schema at that slot disappears entirely (CLAUDE.md).
 */
export function waypointPlaceInput(role: string) {
  return z
    .object({
      name: z
        .string()
        .min(1)
        .describe('Place name exactly as it appeared in the search result, for example "판교역"'),
      roadAddress: z
        .string()
        .optional()
        .describe('Road-name address, built from the search result roadname and roadjibun'),
      lotAddress: z
        .string()
        .optional()
        .describe('Lot-number address, built from the search result address and jibun'),
      tel: z.string().optional().describe('Phone number from the search result'),
      category: z.string().optional().describe('Category name from the search result, catename'),
    })
    .optional()
    .describe(
      `What the ${role} actually is, so the map can label its pin instead of showing bare ` +
        'coordinates. Copy the values verbatim from the search result the coordinates came ' +
        'from — do not reword, shorten or guess them. Omit any field you are unsure of; name ' +
        'alone is already worth sending. Leave the whole object out when the user supplied ' +
        'raw coordinates and no place is known.',
    );
}

/** The place received per slot. Also the shape of `_meta.places` sent to the template. */
export interface WaypointPlace {
  name: string;
  roadAddress?: string;
  lotAddress?: string;
  tel?: string;
  category?: string;
}

/**
 * `_meta.places` sent to the template. Slot layout differs per tool, so the fields used differ.
 *
 * | Tool | Fields used |
 * |---|---|
 * | `find_route` · `find_walking_route` | `start` · `end` · `vias` |
 * | `optimize_waypoint_order` | `points`, matched to **the response `optimize[]` order** |
 * | `get_distance_matrix` | `origins` · `destinations`, in request order |
 *
 * Arrays **keep their length even with empty slots** (`null`). If they drift, names end up on
 * the wrong pins, which is worse than having no name.
 */
export interface WaypointPlaces {
  start?: WaypointPlace;
  end?: WaypointPlace;
  /** Vias must **keep their order** to match the pins. Leave unknown slots as `null`. */
  vias?: (WaypointPlace | null)[];
  points?: (WaypointPlace | null)[];
  origins?: (WaypointPlace | null)[];
  destinations?: (WaypointPlace | null)[];
}

/**
 * Collects the received places into the shape carried in `_meta`. **`undefined` if there are
 * none**: an empty object would make the template read it as "names exist".
 */
export function collectWaypointPlaces(input: {
  start?: WaypointPlace;
  end?: WaypointPlace;
  vias?: { place?: WaypointPlace }[];
}): WaypointPlaces | undefined {
  const vias = input.vias?.map((via) => via.place ?? null);
  const hasVia = vias?.some((place) => place !== null) ?? false;

  if (!input.start && !input.end && !hasVia) return undefined;

  return {
    ...(input.start ? { start: input.start } : {}),
    ...(input.end ? { end: input.end } : {}),
    ...(hasVia && vias ? { vias } : {}),
  };
}

/** Keeps only lists that hold at least one place. If all are `null`, there is no reason to send. */
function filled(
  places: (WaypointPlace | null)[] | undefined,
): (WaypointPlace | null)[] | undefined {
  return places?.some((place) => place !== null) ? places : undefined;
}

/** Distance matrix: request order is the order of response `origins` and `destinations`. */
export function matrixPlaces(input: {
  points?: { place?: WaypointPlace }[];
  dests?: { place?: WaypointPlace }[];
}): WaypointPlaces | undefined {
  const origins = filled(input.points?.map((point) => point.place ?? null));
  const destinations = filled(input.dests?.map((dest) => dest.place ?? null));

  if (!origins && !destinations) return undefined;
  return { ...(origins ? { origins } : {}), ...(destinations ? { destinations } : {}) };
}

/**
 * Matches by coordinates to **line them up in response order.**
 *
 * The waypoint optimization response comes in visiting order with `index` pointing to the
 * request order, but the spec does not say what that number counts (vias only, or including
 * origin and destination). **Miscounting would put names on the wrong pins**, so the number is
 * not trusted and coordinates are matched instead; the coordinates in the response are the very
 * values we just sent, so they match exactly.
 */
export function alignPlacesByCoordinate(
  candidates: { x?: number; y?: number; place?: WaypointPlace }[],
  targets: { x?: number; y?: number }[],
): (WaypointPlace | null)[] | undefined {
  return filled(
    targets.map((target) => {
      const hit = candidates.find(
        (candidate) =>
          candidate.place !== undefined &&
          candidate.x !== undefined &&
          candidate.y !== undefined &&
          target.x !== undefined &&
          target.y !== undefined &&
          near(candidate.x, target.x) &&
          near(candidate.y, target.y),
      );
      return hit?.place ?? null;
    }),
  );
}

/** Coordinates may come back with fewer digits, so points within about 1 m are the same slot. */
const SAME_POINT_DEGREES = 0.00001;

function near(a: number, b: number): boolean {
  return Math.abs(a - b) <= SAME_POINT_DEGREES;
}
