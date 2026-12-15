import { describe, expect, it } from 'vitest';
import { CATEGORY_COUNT, findCategoryCodes } from '@/tools/lookup/category-codes';

const codes = (query: string, limit = 10): string[] =>
  findCategoryCodes(query, limit).map((entry) => entry.code);

describe('findCategoryCodes', () => {
  it('table is not empty', () => {
    expect(CATEGORY_COUNT).toBeGreaterThan(1000);
  });

  it('puts exact name matches first', () => {
    expect(codes('카페')[0]).toBe('100600');
    expect(codes('편의점')[0]).toBe('110700');
    expect(codes('주차장')[0]).toBe('161700');
  });

  it('puts higher levels first within the same rank', () => {
    // Useful only if 100600 (cafe) comes before 100604 (Starbucks drive-thru).
    const result = codes('카페', 20);
    expect(result.indexOf('100600')).toBeLessThan(result.indexOf('100604'));
  });

  it('finds partial matches too', () => {
    expect(codes('충전소')).toContain('152100');
    expect(codes('치과')).toContain('121016');
  });

  it('finds child brands by a parent category name', () => {
    // "편의점" (convenience store) must match both GS25 and CU to cover the whole category.
    const result = codes('편의점', 30);
    expect(result).toContain('110701');
    expect(result).toContain('110704');
  });

  it('returns only codes starting with the given code', () => {
    expect(codes('110700')).toEqual(['110700']);
    expect(codes('1107', 30).every((code) => code.startsWith('1107'))).toBe(true);
  });

  it('includes the parent category path', () => {
    const [cu] = findCategoryCodes('110704', 1);
    expect(cu?.path).toBe('쇼핑/편의 > 편의점 > CU');
  });

  it('does not exceed limit', () => {
    expect(findCategoryCodes('학교', 3)).toHaveLength(3);
  });

  it('is case-insensitive', () => {
    expect(codes('cu')).toContain('110704');
    expect(codes('CU')).toContain('110704');
  });

  it('returns an empty array for no match or an empty query', () => {
    expect(findCategoryCodes('존재하지않는분류이름', 10)).toEqual([]);
    expect(findCategoryCodes('   ', 10)).toEqual([]);
  });
});
