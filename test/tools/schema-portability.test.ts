import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { normalizeObjectSchema } from '@modelcontextprotocol/sdk/server/zod-compat.js';
import { toJsonSchemaCompat } from '@modelcontextprotocol/sdk/server/zod-json-schema-compat.js';
import { dataEnvelopeOutputSchema } from '@/tools/common/schema/inavi-response.schema';
import {
  nearbyCategoryDataSchema,
  optimalPositionDataSchema,
  searchDataSchema,
} from '@/tools/search/schema/search.output.schema';
import {
  geocodeDataSchema,
  reverseGeocodeDataSchema,
} from '@/tools/geocoding/schema/geocoding.output.schema';
import {
  optimizeDataSchema,
  routeDataSchema,
  walkingRouteDataSchema,
} from '@/tools/route/schema/route.output.schema';
import { toDataEnvelope, type DataEnvelope, type EnvelopeShape } from '@/tools/common/envelope';
import { dropIsHighWay } from '@/tools/route/drop-ishighway';
import { mergeRouteTimes } from '@/tools/route/kst-time';

import searchFixture from '../fixtures/search.response.json';
import globalSearchFixture from '../fixtures/global-search.response.json';
import nearbyFixture from '../fixtures/nearby-category-search.response.json';
import geocodeFixture from '../fixtures/geocode.response.json';
import reverseFixture from '../fixtures/reverse-geocode.response.json';
import entryPointsFixture from '../fixtures/optimal-position-search.response.json';
import routeFixture from '../fixtures/route.response.json';
import routeTimeFixture from '../fixtures/route-time.response.json';
import pedestrianFixture from '../fixtures/route-pedestrian.response.json';
import optimizeFixture from '../fixtures/route-optimize-points-10.response.json';

/**
 * Keeps the published JSON Schema working on every host.
 *
 * This repo has already had an incident of this kind: `stripToolSchemaDialect` exists because a
 * single `$schema` tag stalled tool calls in Claude Desktop **without any error**.
 * MCP Inspector's Schema portability check looks at the same thing.
 *
 * INAVI Maps Docs MCP Server resolved the same warning the same way.
 */

/** Converts with the same settings the SDK uses for `tools/list`. */
function toJsonSchema(shape: Record<string, z.ZodTypeAny>): Record<string, unknown> {
  const obj = normalizeObjectSchema(shape);
  if (!obj) throw new Error('스키마를 변환하지 못했습니다.');

  return toJsonSchemaCompat(obj, { strictUnions: true, pipeStrategy: 'output' }) as Record<
    string,
    unknown
  >;
}

const DATA_SCHEMAS: [string, z.ZodTypeAny][] = [
  ['search_places', searchDataSchema],
  ['search_nearby_category', nearbyCategoryDataSchema],
  ['find_entry_points', optimalPositionDataSchema],
  ['geocode_address', geocodeDataSchema],
  ['reverse_geocode', reverseGeocodeDataSchema],
  ['find_route', routeDataSchema],
  ['find_walking_route', walkingRouteDataSchema],
  ['optimize_waypoint_order', optimizeDataSchema],
];

const SCHEMAS = DATA_SCHEMAS.map(
  ([name, data]) => [name, toJsonSchema(dataEnvelopeOutputSchema(data, name))] as const,
);

/**
 * Keywords that actually constrain a value. With none, the node equals `true` and accepts
 * anything.
 */
const VALIDATION_KEYWORDS = new Set([
  'type',
  'enum',
  'const',
  'allOf',
  'anyOf',
  'oneOf',
  'not',
  '$ref',
  'properties',
  'required',
  'additionalProperties',
  'patternProperties',
  'items',
  'prefixItems',
  'contains',
  'minItems',
  'maxItems',
  'uniqueItems',
  'minimum',
  'maximum',
  'exclusiveMinimum',
  'exclusiveMaximum',
  'multipleOf',
  'minLength',
  'maxLength',
  'pattern',
  'format',
  'minProperties',
  'maxProperties',
  'propertyNames',
]);

type Visit = (node: Record<string, unknown>, path: string) => void;

/**
 * Walks every schema node. `additionalProperties: true` is a keyword's value, not a node.
 */
function walk(node: unknown, path: string, visit: Visit): void {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return;
  const schema = node as Record<string, unknown>;
  visit(schema, path);

  const properties = schema.properties;
  if (properties && typeof properties === 'object') {
    for (const [name, child] of Object.entries(properties)) walk(child, `${path}.${name}`, visit);
  }
  for (const key of ['items', 'additionalProperties']) {
    const child = schema[key];
    if (child && typeof child === 'object') walk(child, `${path}.${key}`, visit);
  }
}

describe('published schema compatibility', () => {
  it.each(SCHEMAS)('%s — has no position without a validation keyword', (_name, schema) => {
    const empty: string[] = [];
    walk(schema, 'outputSchema', (node, path) => {
      if (!Object.keys(node).some((key) => VALIDATION_KEYWORDS.has(key))) empty.push(path);
    });

    // z.unknown() produces such nodes. Use anyObject().
    expect(empty).toEqual([]);
  });

  it.each(SCHEMAS)('%s — does not use internal pointers ($ref)', (_name, schema) => {
    // Sharing a zod instance within one schema makes the conversion point later uses at a $ref.
    // For clients that do not resolve pointers, the schema at that spot disappears entirely.
    expect(JSON.stringify(schema)).not.toContain('$ref');
  });

  it.each(SCHEMAS)('%s — body objects do not forbid additional fields', (_name, schema) => {
    const closed: string[] = [];
    walk((schema.properties as Record<string, unknown>).data, 'data', (node, path) => {
      if (node.additionalProperties === false) closed.push(path);
    });

    // Lets undeclared fields pass through as is. Use openObject().
    expect(closed).toEqual([]);
  });

  it('keeps the envelope itself closed', () => {
    // We build { header, data } ourselves. Nothing else can get mixed in.
    for (const [, schema] of SCHEMAS) {
      expect(schema.additionalProperties).toBe(false);
      expect(schema.required).toEqual(['header', 'data']);
    }
  });
});

/**
 * Before sending a response, the SDK validates `structuredContent` against this schema and turns
 * the tool call into an error on failure. So **a response the schema rejects is a runtime outage**.
 */
/**
 * Tools that do not send the response as is must be checked **in the exact shape they send**.
 * The fifth slot is the extra work a tool does after building the envelope.
 */
type Fixture = [string, z.ZodTypeAny, unknown, EnvelopeShape, ((e: DataEnvelope) => DataEnvelope)?];

const FIXTURES: Fixture[] = [
  ['통합 검색', searchDataSchema, searchFixture, 'rename'],
  ['다국어 검색', searchDataSchema, globalSearchFixture, 'rename'],
  ['주변 분류 검색', nearbyCategoryDataSchema, nearbyFixture, 'rename'],
  ['지오코딩', geocodeDataSchema, geocodeFixture, 'rename'],
  ['리버스 지오코딩', reverseGeocodeDataSchema, reverseFixture, 'rename'],
  ['최적 지점', optimalPositionDataSchema, entryPointsFixture, 'asIs'],
  // isHighWay is wrong, so it is dropped before sending (drop-ishighway.ts).
  ['경로 탐색', routeDataSchema, routeFixture, 'unwrap', dropIsHighWay],
  // The times[] parts are merged into one ISO string before sending (kst-time.ts).
  [
    '경로 예측',
    routeDataSchema,
    routeTimeFixture,
    'unwrap',
    (envelope) => dropIsHighWay(mergeRouteTimes(envelope)),
  ],
  ['도보 경로', walkingRouteDataSchema, pedestrianFixture, 'unwrap'],
  ['TSP', optimizeDataSchema, optimizeFixture, 'unwrap'],
];

describe('real responses pass the output schema', () => {
  it.each(FIXTURES)('%s', (_label, dataSchema, raw, shape, after) => {
    const envelope = (after ?? identity)(toDataEnvelope(raw, shape));
    const result = z.object(dataEnvelopeOutputSchema(dataSchema, 'x')).safeParse(envelope);

    const issues = result.success
      ? ''
      : result.error.issues.map((i) => `${i.path.join('.')} — ${i.message}`).join('; ');
    expect(result.success, issues).toBe(true);
  });

  it.each(FIXTURES)(
    '%s — declarations cover all real fields',
    (_label, dataSchema, raw, shape, after) => {
      // Passing is not enough. The body is open, so undeclared fields pass too.
      // But if a field is undeclared, the model cannot know what it means. So count them.
      const envelope = (after ?? identity)(toDataEnvelope(raw, shape));
      const schema = toJsonSchema(dataEnvelopeOutputSchema(dataSchema, 'x'));
      const data = (schema.properties as Record<string, unknown>).data;

      const undeclared = findUndeclared(envelope.data, data, 'data');

      expect([...new Set(undeclared)].sort()).toEqual([]);
    },
  );
});

const identity = (envelope: DataEnvelope): DataEnvelope => envelope;

/**
 * Walks the value and the schema side by side and collects **undeclared keys**.
 *
 * Deliberately open spots like `subpoi.poi[]` (empty `properties` and
 * `additionalProperties: true`) are not counted: their shape was intentionally left unstated.
 */
function findUndeclared(value: unknown, schema: unknown, path: string): string[] {
  if (!schema || typeof schema !== 'object') return [];
  const node = schema as { properties?: Record<string, unknown>; items?: unknown };

  if (Array.isArray(value)) {
    return node.items ? value.flatMap((v) => findUndeclared(v, node.items, `${path}[]`)) : [];
  }
  if (value === null || typeof value !== 'object') return [];

  const properties = node.properties ?? {};
  // Skip spots whose shape was intentionally left unstated.
  if (Object.keys(properties).length === 0) return [];

  return Object.entries(value).flatMap(([key, child]) =>
    key in properties
      ? findUndeclared(child, properties[key], `${path}.${key}`)
      : [`${path}.${key}`],
  );
}
