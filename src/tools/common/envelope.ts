/**
 * Normalizes response envelopes to `{ header, data }`.
 *
 * iNavi's original envelopes come in four shapes. One rule covers all four: **put the whole body
 * into a single `data` slot**.
 *
 * | Shape | API | Original | Operation |
 * |---|---|---|---|
 * | `rename` | search (3 kinds), geocoding, reverse, spatial | `{ header, search: {…} }` | rename |
 * | `asIs`   | optimal position search | `{ header, data: {…} }` | none |
 * | `unwrap` | car route, predicted, walking, TSP | `{ header, route: { data: {…} } }` | unwrap |
 * | `wrap`   | RDM | `{ header, mode, origins, … }` | wrap |
 *
 * `unwrap` strips `route` and lifts `route.data`. A plain rename would yield `data.data`.
 * `wrap` creates a missing wrapper, since RDM alone has no body wrapper key.
 *
 * **All four operations can be reversed to the original without any input.** Tools map 1:1 to
 * APIs, so the tool name alone tells which shape it was.
 */

import type { INaviResponseHeader } from '@/types/inavi-api.types';

/** Shape of the original envelope. Fixed per tool. */
export type EnvelopeShape = 'rename' | 'asIs' | 'unwrap' | 'wrap';

/** What the template should draw (`_meta.kind`). Used because every top-level key is now `data`. */
export const PAYLOAD_KINDS = [
  'search',
  'nearby',
  'geocode',
  'reverse',
  'entry-points',
  'boundary',
  'route',
  'walking-route',
  'optimize',
  'matrix',
] as const;

export type PayloadKind = (typeof PAYLOAD_KINDS)[number];

export interface DataEnvelope {
  header: INaviResponseHeader;
  data: Record<string, unknown>;
  // The SDK's structuredContent requires an index signature.
  [key: string]: unknown;
}

/**
 * Moves the original response into `{ header, data }`.
 *
 * For an unknown shape, the body goes into `data` as is. When the response structure changes, a
 * mismatched envelope is easier to notice than lost values.
 */
export function toDataEnvelope(raw: unknown, shape: EnvelopeShape): DataEnvelope {
  const { header, ...rest } = (raw ?? {}) as {
    header?: INaviResponseHeader;
    [key: string]: unknown;
  };

  return {
    header: header ?? { isSuccessful: false, resultCode: -1, resultMessage: 'No header' },
    data: dropResult(readBody(rest, shape)),
  };
}

function readBody(rest: Record<string, unknown>, shape: EnvelopeShape): Record<string, unknown> {
  if (shape === 'wrap') return rest;

  const [firstKey] = Object.keys(rest);
  // With no result, the body key is omitted entirely (e.g. reverse geocoding over the sea).
  if (firstKey === undefined) return {};

  const body = rest[firstKey];
  if (!isRecord(body)) return {};

  if (shape === 'unwrap') {
    return isRecord(body.data) ? body.data : body;
  }
  return body;
}

/**
 * Removes `result` (boolean) from the body.
 *
 * It duplicates `header.isSuccessful`, and `INaviHttpClient` already checks only the latter.
 * This also avoids a `data.result` name clash. Applied to the top level only.
 */
function dropResult(body: Record<string, unknown>): Record<string, unknown> {
  if (typeof body.result !== 'boolean') return body;
  const { result: _dropped, ...rest } = body;
  return rest;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}
