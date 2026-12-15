import { describe, expect, it } from 'vitest';
import { adviseError } from '@/clients/inavi-error';
import { INaviApiError } from '@/clients/inavi-http.client';

describe('adviseError', () => {
  it('classifies quota exhaustion separately', () => {
    // TSP and RDM allow only 10 calls a day. Retrying is useless; the user must be told.
    const { kind, hint } = adviseError(302);

    expect(kind).toBe('quota');
    expect(hint).toContain('Retrying will not help');
  });

  it('says retrying is useless on authentication failure', () => {
    expect(adviseError(300).kind).toBe('tell-user');
    expect(adviseError(300).hint).toContain('Retrying will not help');
  });

  it('classifies server errors as retryable', () => {
    expect(adviseError(102).kind).toBe('retryable');
    expect(adviseError(500).kind).toBe('retryable');
  });

  it('points to the correction tool when coordinates do not match a road', () => {
    for (const code of [533, 534, 670, 671]) {
      expect(adviseError(code).kind).toBe('bad-argument');
      expect(adviseError(code).hint).toContain('find_entry_points');
    }
  });

  it('advises broadening the query when there are no results', () => {
    expect(adviseError(100).kind).toBe('bad-argument');
    expect(adviseError(100).hint).toContain('Broaden');
  });

  it('classifies codes missing from the table by range', () => {
    expect(adviseError(559).kind).toBe('bad-argument');
    expect(adviseError(693).kind).toBe('bad-argument');
    expect(adviseError(407).kind).toBe('bad-argument');
    expect(adviseError(7).kind).toBe('tell-user');
  });

  it('hint says "what to do next"', () => {
    // The raw message alone leaves the model nothing to do. It must contain an action verb.
    const ACTION =
      /\b(retry|retrying|broaden|check|supply|call|tell|correct|move|reduce|split|pass|drop|change|rephrase|use)\b/i;

    for (const code of [100, 101, 102, 300, 302, 400, 533, 690]) {
      expect(adviseError(code).hint).toMatch(ACTION);
    }
  });
  it('hint contains no Korean', () => {
    // The model reads this string. With far more English training data, it follows
    // instructions more accurately in English.
    for (const code of [100, 101, 102, 201, 300, 302, 400, 533, 537, 670, 691, 999]) {
      expect(adviseError(code).hint).not.toMatch(/[가-힣]/);
    }
  });
});

describe('INaviApiError', () => {
  it('keeps the original message and appends the hint', () => {
    const error = new INaviApiError(302, 'Limit Exceeded');

    expect(error.message).toContain('302 - Limit Exceeded');
    expect(error.message).toContain(error.hint);
    expect(error.kind).toBe('quota');
  });
});
