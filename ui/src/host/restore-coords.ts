import type { RouteCoord, ToolPayload } from '../shared/payload';

/**
 * Restores coordinates the server sent separately in `_meta` into the body.
 *
 * Coordinate arrays weigh heavily on the conversation, so by default they leave the body. They come
 * in `_meta`, which reaches only the template, not the model (measured up to 7,357 coordinates).
 * The server-side counterpart is `src/tools/common/split-coords.ts`.
 *
 * Placement is by **order**. The server sends them in the same order and length.
 *
 * Filled in here before drawing so renderers need not handle coordinate-less responses.
 */
export function restoreCoords(
  payload: ToolPayload | undefined,
  meta: Record<string, unknown> | undefined,
): ToolPayload | undefined {
  if (!payload) return payload;

  restoreInto(pathHolders(payload), meta?.routeCoords, 'coords');
  restoreInto(polygonHolders(payload), meta?.polygonCoords, 'polygon');

  return payload;
}

/** Route sections. Car, predicted and walking share the same structure. */
function pathHolders(payload: ToolPayload): CoordHolder[] | undefined {
  const paths = payload.data?.paths;
  return Array.isArray(paths) ? (paths as CoordHolder[]) : undefined;
}

/**
 * Polygons. One district may come as several (islands included), so the order is **flattened**.
 * The server detaches them in the same order.
 */
function polygonHolders(payload: ToolPayload): CoordHolder[] | undefined {
  const groups = payload.data?.polygondata;
  if (!Array.isArray(groups)) return undefined;

  const holders: CoordHolder[] = [];
  for (const group of groups) {
    if (!Array.isArray(group?.polygonlist)) return undefined;
    holders.push(...(group.polygonlist as CoordHolder[]));
  }
  return holders;
}

interface CoordHolder {
  [key: string]: unknown;
}

function restoreInto(holders: CoordHolder[] | undefined, stored: unknown, key: string): void {
  if (!holders || !Array.isArray(stored)) return;

  holders.forEach((holder, index) => {
    // Leave it alone if includeCoords already put them in the body.
    const existing = holder[key];
    if (Array.isArray(existing) && existing.length > 0) return;

    const list: unknown = stored[index];
    if (Array.isArray(list)) holder[key] = list as RouteCoord[];
  });
}
