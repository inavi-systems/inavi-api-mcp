import { describe, expect, it } from 'vitest';
import { toolResult } from '@/tools/common/tool-result';
import type { DataEnvelope } from '@/tools/common/envelope';

const body: DataEnvelope = {
  header: { isSuccessful: true, resultCode: 0, resultMessage: 'success' },
  data: { poi: [{ name: 'A', x: '127.1', y: '37.5' }] },
};

describe('toolResult', () => {
  it('sends compact JSON in the text content', () => {
    const result = toolResult(body, { kind: 'search', showMap: false });
    const text = result.content[0]?.text ?? '';

    expect(text).toBe(JSON.stringify(body));
    expect(text).not.toContain('\n');
    expect(JSON.parse(text)).toEqual(result.structuredContent);
  });
});
