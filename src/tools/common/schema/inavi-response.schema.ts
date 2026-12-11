import { z } from 'zod';
import { PAYLOAD_KINDS } from '@/tools/common/envelope';

/**
 * Header common to every iNavi response.
 *
 * This object comes from iNavi, so it is left open: new fields pass through as is.
 * The envelope itself (`{ header, data }`), on the other hand, is ours, so it is closed.
 */
export const inaviHeaderSchema = z
  .object({
    isSuccessful: z.boolean().describe('Whether the API call succeeded'),
    resultCode: z.number().describe('Result code. 0 means success'),
    resultMessage: z.string().describe('Result message'),
  })
  .passthrough();

/**
 * Tool response envelope: `{ header, data }`.
 *
 * The body structure is declared per tool with its real shape. When `outputSchema` is present,
 * SDK v1 requires `structuredContent` and turns the tool call into an error if validation fails.
 *
 * **So every body field is declared optional.** iNavi often omits fields that have no value
 * (reverse geocoding's `location`, search's `adm`). Declaring them required would turn such
 * valid responses into errors. Validation only checks pass/fail and does not replace
 * `structuredContent`, so fields not in the declaration still go out unchanged.
 */
export function dataEnvelopeOutputSchema(dataSchema: z.ZodTypeAny, description: string) {
  return {
    header: inaviHeaderSchema,
    data: dataSchema.describe(description),
    ...mapViewOutputSchema(),
  };
}

/**
 * Map view hints copied into `structuredContent` (see `toolResult`).
 *
 * The envelope is closed (`additionalProperties: false`) and hosts validate `structuredContent`
 * against it, so these keys must be declared. Optional, so a bare `{ header, data }` still passes.
 * Built per call: sharing zod instances across schemas would emit `$ref`.
 */
function mapViewOutputSchema() {
  return {
    kind: z
      .enum(PAYLOAD_KINDS)
      .optional()
      .describe('Map view only: which renderer draws this result. Ignore in answers.'),
    showMap: z
      .boolean()
      .optional()
      .describe('Map view only: whether the map is shown. Ignore in answers.'),
    encodedRoute: z
      .object({
        line: z.string().describe('Encoded polyline, precision 6'),
        parts: z.array(z.number().int()).describe('Per path: newPoints * 2 + sharesJunction'),
      })
      .optional()
      .describe('Map view only: data.paths[] coords, encoded. Ignore in answers.'),
    encodedPolygons: z
      .array(z.string())
      .optional()
      .describe('Map view only: boundary polygons, encoded. Ignore in answers.'),
    places: z
      .object({
        start: placeOutput(),
        end: placeOutput(),
        vias: placeListOutput(),
        points: placeListOutput(),
        origins: placeListOutput(),
        destinations: placeListOutput(),
      })
      .optional()
      .describe('Map view only: pin labels taken from the tool input. Ignore in answers.'),
    toolInput: anyObject(
      'Map view only: the arguments this result was produced with. Ignore in answers.',
    ).optional(),
  };
}

/** One labelled pin. Open, like body objects: it echoes model input and must never fail. */
function placeOutput() {
  return openObject({ name: z.string().optional() }).optional();
}

function placeListOutput() {
  return z.array(openObject({ name: z.string().optional() }).nullable()).optional();
}

/** Concisely declares a field whose value may be absent. */
export const opt = {
  str: (description: string) => z.string().optional().describe(description),
  num: (description: string) => z.number().optional().describe(description),
  bool: (description: string) => z.boolean().optional().describe(description),
};

/**
 * An object that also accepts fields beyond those declared.
 *
 * A plain `z.object()` becomes `additionalProperties: false` in JSON Schema.
 * But we **pass undeclared fields through as is**: when iNavi adds a field, it ships before our
 * declaration does. If the schema said "no additional fields", clients that validate against
 * the published schema would reject perfectly good responses.
 * So every object on the body side is opened with this (`additionalProperties: true`).
 *
 * ⚠️ **Do not reuse a returned instance within one schema.** The SDK's conversion expands the
 * same instance only once and points to it elsewhere with `$ref: "#/properties/..."`; for
 * clients that do not resolve internal pointers, the schema at those places disappears entirely.
 * Call it anew for each place.
 */
export function openObject<T extends z.ZodRawShape>(shape: T) {
  return z.object(shape).passthrough();
}

/**
 * An object of unknown shape. Used instead of `z.unknown()`.
 *
 * `z.unknown()` becomes an empty schema (`{}`) with no validation keywords. It is legal, but some
 * MCP clients reject or mishandle it, so the tool works on one host and fails on another.
 */
export function anyObject(description: string) {
  return z.object({}).passthrough().describe(description);
}
