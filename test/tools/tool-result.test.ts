import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { toolResult } from '@/tools/common/tool-result';
import type { DataEnvelope } from '@/tools/common/envelope';
import { anyObject, dataEnvelopeOutputSchema } from '@/tools/common/schema/inavi-response.schema';

const body: DataEnvelope = {
  header: { isSuccessful: true, resultCode: 0, resultMessage: 'success' },
  data: { poi: [{ name: 'A', x: '127.1', y: '37.5' }] },
};

describe('toolResult', () => {
  it('sends compact JSON of the body alone in the text content', () => {
    const result = toolResult(body, { kind: 'search', showMap: true });
    const text = result.content[0]?.text ?? '';

    expect(text).toBe(JSON.stringify(body));
    expect(text).not.toContain('\n');
  });

  it('copies kind and showMap into structured content for hosts that drop _meta', () => {
    const result = toolResult(body, { kind: 'boundary', showMap: false });

    expect(result.structuredContent).toEqual({ ...body, kind: 'boundary', showMap: false });
    expect(result._meta).toMatchObject({ kind: 'boundary', showMap: false });
  });

  it('keeps structured content valid against the closed envelope schema', () => {
    // Hosts validate with additionalProperties: false on the envelope; strict() mirrors that.
    const schema = z.object(dataEnvelopeOutputSchema(anyObject('x'), 'x')).strict();

    for (const showMap of [true, false]) {
      const result = toolResult(body, { kind: 'route', showMap });
      expect(schema.safeParse(result.structuredContent).success).toBe(true);
    }
    // A bare envelope (no hints) still passes.
    expect(schema.safeParse(body).success).toBe(true);
    // An unknown kind does not.
    expect(schema.safeParse({ ...body, kind: 'nope' }).success).toBe(false);
  });
});
