import type { ToolPayload } from '../shared/payload';
import { decodePolygons, decodeRouteSegments, type EncodedRoute } from '../shared/polyline';
import { readToolInput } from './tool-context';

/**
 * Builds the map data the renderers read, in the same shape as the result `_meta`.
 *
 * Some hosts drop `_meta` from the result they hand to the view, so the server also puts the
 * map data in `structuredContent` (coordinates as encoded polylines). Each field is taken from
 * `structuredContent` first, then from `_meta`:
 *
 * | Field | `structuredContent` | `_meta` |
 * |---|---|---|
 * | `kind` · `showMap` · `places` | same key | same key |
 * | `toolInput` | same key (`resolveToolInput`) | same key |
 * | `routeCoords` | `encodedRoute`, decoded | `routeCoords` |
 * | `polygonCoords` | `encodedPolygons`, decoded | `polygonCoords` |
 *
 * Decoded coordinates are used only when they line up with the body (one list per
 * `data.paths[]` entry, or per flattened polygon). Otherwise `_meta` is used, so a broken copy
 * never hides a good one. Polygons stay open as received, as they do in `_meta`.
 */
export function resolveMapMeta(
  structured: unknown,
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> {
  const sc = isRecord(structured) ? structured : {};
  const payload = sc as ToolPayload;
  const resolved: Record<string, unknown> = { ...meta };

  for (const key of ['kind', 'showMap', 'places'] as const) {
    if (sc[key] !== undefined) resolved[key] = sc[key];
  }

  const toolInput = resolveToolInput(sc, meta);
  if (toolInput) resolved.toolInput = toolInput;

  const routeCoords = decodeRoute(sc.encodedRoute, pathCount(payload));
  if (routeCoords) resolved.routeCoords = routeCoords;

  const polygonCoords = decodeBoundary(sc.encodedPolygons, polygonCount(payload));
  if (polygonCoords) resolved.polygonCoords = polygonCoords;

  return resolved;
}

/**
 * The arguments the result was produced with: `structuredContent.toolInput`, else
 * `_meta.toolInput`. An empty or missing value counts as absent, so it never erases arguments
 * taken from the tool-input notification (`readToolInput`). Cheap on its own, without decoding
 * coordinates, so `main.ts` can call it before drawing.
 */
export function resolveToolInput(
  structured: unknown,
  meta: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
  return readToolInput(isRecord(structured) ? structured : undefined) ?? readToolInput(meta);
}

function decodeRoute(value: unknown, expected: number | undefined) {
  if (expected === undefined || !isRecord(value)) return undefined;
  const { line, parts } = value as Partial<EncodedRoute>;
  if (typeof line !== 'string' || !Array.isArray(parts)) return undefined;

  const segments = decodeRouteSegments({ line, parts });
  return segments?.length === expected ? segments : undefined;
}

function decodeBoundary(value: unknown, expected: number | undefined) {
  if (expected === undefined || !Array.isArray(value)) return undefined;
  if (!value.every((item) => typeof item === 'string')) return undefined;

  const polygons = decodePolygons(value as string[]);
  return polygons.length === expected ? polygons : undefined;
}

function pathCount(payload: ToolPayload): number | undefined {
  const paths = payload.data?.paths;
  return Array.isArray(paths) ? paths.length : undefined;
}

function polygonCount(payload: ToolPayload): number | undefined {
  const groups = payload.data?.polygondata;
  if (!Array.isArray(groups)) return undefined;

  let count = 0;
  for (const group of groups) {
    if (!Array.isArray(group?.polygonlist)) return undefined;
    count += group.polygonlist.length;
  }
  return count;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
