/**
 * Tools for removing only the coordinate arrays from responses.
 *
 * Coordinate arrays are what weigh on the conversation. A 15 km route brings 149 points, and an
 * administrative polygon brings 392 for a single neighborhood. The model rarely needs those
 * values; distance, duration, tolls and per-segment traffic are enough to compose an answer.
 *
 * So coordinates go **only to the template, bypassing the model.** It was verified in Claude
 * Desktop that a tool response's `_meta` reaches only the template and not the model context
 * (up to 7,357 coordinates).
 *
 * It only moves the coordinate arrays whole into `_meta`; the `includeCoords` input reverts it.
 *
 * **These two are the only things trimmed.** For list responses, the caller can set the amount
 * with `reqcount` and `startposition`, so the server does not trim them in advance.
 *
 * All take the `{ header, data }` structure produced by `toDataEnvelope` as input.
 */

import type { DataEnvelope } from '@/tools/common/envelope';

/** A single coordinate. Unlike search/geocoding, route and polygon coordinates are numbers. */
export interface Coord {
  x: number;
  y: number;
}

export interface SplitResult {
  /** Response for the model. A new object if anything was removed, otherwise the original. */
  body: DataEnvelope;
  /** The removed coordinates. `undefined` if there was nothing to remove. */
  coords?: Coord[][];
}

/**
 * Removes `data.paths[].coords` from route responses. Car, predicted and walking share this shape.
 *
 * The removed array has the same order and length as `paths[]`.
 */
export function splitPathCoords(envelope: DataEnvelope): SplitResult {
  return split(
    envelope,
    (body) => {
      const paths = body.data.paths;
      if (!Array.isArray(paths)) return undefined;
      return paths as CoordHolder[];
    },
    'coords',
  );
}

/**
 * Removes `data.polygondata[].polygonlist[].polygon` from polygon responses.
 *
 * The removed array is in **the flattened order of the polygon list**. One administrative area
 * can come as several polygons (including islands), so the template reinserts them in that order.
 */
export function splitPolygonCoords(envelope: DataEnvelope): SplitResult {
  return split(
    envelope,
    (body) => {
      const groups = body.data.polygondata;
      if (!Array.isArray(groups)) return undefined;

      const holders: CoordHolder[] = [];
      for (const group of groups) {
        // The spec declares polygonlist as an object, but the response is an array (verified).
        const list = (group as { polygonlist?: unknown } | null)?.polygonlist;
        if (!Array.isArray(list)) return undefined;
        holders.push(...(list as CoordHolder[]));
      }
      return holders;
    },
    'polygon',
  );
}

interface CoordHolder {
  [key: string]: unknown;
}

/**
 * Shared procedure: finds the objects holding coordinates, deletes that key and collects values.
 *
 * For an unknown shape, does nothing and returns the original as is. When the response structure
 * changes, a heavier conversation is better than silently losing values.
 */
function split(
  envelope: DataEnvelope,
  readHolders: (body: DataEnvelope) => CoordHolder[] | undefined,
  key: string,
): SplitResult {
  const holders = readHolders(envelope);
  if (!holders) return { body: envelope };

  const coords = holders.map((holder) =>
    Array.isArray(holder[key]) ? (holder[key] as Coord[]) : [],
  );
  if (coords.every((list) => list.length === 0)) return { body: envelope };

  const body = structuredClone(envelope);
  readHolders(body)?.forEach((holder) => {
    delete holder[key];
  });

  return { body, coords };
}
