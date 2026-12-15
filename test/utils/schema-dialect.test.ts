import { describe, expect, it } from 'vitest';
import { stripToolSchemaDialect } from '@/utils/schema-dialect';

const DRAFT_07 = 'http://json-schema.org/draft-07/schema#';

describe('stripToolSchemaDialect', () => {
  it('recursively removes $schema from input/output schemas in tools/list responses', () => {
    const message = {
      result: {
        tools: [
          {
            name: 'search_places',
            inputSchema: {
              $schema: DRAFT_07,
              type: 'object',
              properties: { vias: { $schema: DRAFT_07, type: 'array' } },
            },
            outputSchema: { $schema: DRAFT_07, type: 'object' },
          },
        ],
      },
    };

    stripToolSchemaDialect(message);

    expect(JSON.stringify(message)).not.toContain('draft-07');
    // The rest of the schema is left untouched.
    expect(message.result.tools[0]?.inputSchema.type).toBe('object');
  });

  it('leaves non-tools/list messages untouched', () => {
    const message = { result: { contents: [{ $schema: DRAFT_07 }] } };

    stripToolSchemaDialect(message);

    expect(message.result.contents[0]?.$schema).toBe(DRAFT_07);
  });

  it('is safe for non-object values', () => {
    expect(() => stripToolSchemaDialect(null)).not.toThrow();
    expect(() => stripToolSchemaDialect('text')).not.toThrow();
  });
});
