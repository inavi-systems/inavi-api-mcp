import type { ToolPayload, ToolPayloadData } from '../../ui/src/shared/payload';

/**
 * Moves fixtures (raw iNavi responses) into the envelope the tools send.
 *
 * Fixtures keep the **raw response of each API** as is: they record "this is what iNavi
 * returns", and converting them to the tool response shape would lose the original.
 * So the test side repeats what the server does (`src/tools/common/envelope.ts`).
 *
 * The server code cannot be reused because `@/*` does not resolve in `tsconfig.test-ui.json`.
 * When changing one, check **both**.
 */

/**
 * The four raw envelope shapes. Names match the server's `EnvelopeShape`.
 *
 * | Shape | API | Raw |
 * |---|---|---|
 * | `rename` | unified/multilingual/nearby/geocode/reverse/spatial | `{ header, search: {…} }` |
 * | `asIs`   | optimal point search | `{ header, data: {…} }` |
 * | `unwrap` | route, predictive route, walking route, TSP | `{ header, route: { data: {…} } }` |
 * | `wrap`   | RDM | `{ header, mode, origins, … }` |
 */
export type EnvelopeShape = 'rename' | 'asIs' | 'unwrap' | 'wrap';

/**
 * Extra work a tool does after wrapping the envelope. Same as the fifth slot in
 * `schema-portability.test.ts`.
 */
type AfterEnvelope = (payload: ToolPayload) => ToolPayload;

export function enveloped(raw: unknown, shape: EnvelopeShape, after?: AfterEnvelope): ToolPayload {
  const { header, ...rest } = structuredClone(raw) as Record<string, unknown>;

  const inner = readBody(rest, shape);
  const { result: _dropped, ...data } = inner;

  const payload: ToolPayload = {
    header: header as ToolPayload['header'],
    data: data as ToolPayloadData,
  };
  return after ? after(payload) : payload;
}

/**
 * Only `wrap` has no wrapper key. `asIs` already uses `data`, so it does the same as `rename`.
 */
function readBody(rest: Record<string, unknown>, shape: EnvelopeShape): Record<string, unknown> {
  if (shape === 'wrap') return rest;

  const [firstKey] = Object.keys(rest);
  // With no result, the body key is absent (e.g. reverse geocoding a point at sea).
  if (firstKey === undefined) return {};

  const body = rest[firstKey];
  if (!isRecord(body)) return {};

  if (shape === 'unwrap') {
    return isRecord(body.data) ? body.data : body;
  }
  return body;
}

/**
 * The tool strips these with `dropMatrixText`, so the test strips them too to match reality.
 */
export function droppedMatrixText(payload: ToolPayload): ToolPayload {
  for (const row of payload.data?.rows ?? []) {
    for (const element of row.elements ?? []) {
      delete element.distance?.text;
      delete element.duration?.text;
    }
  }
  return payload;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** Map data the host passes with the result (`kind`, `showMap`, ...), in the `_meta` shape. */
export function meta(kind: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return { kind, showMap: true, ...extra };
}
