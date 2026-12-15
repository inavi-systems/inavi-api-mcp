import { describe, expect, it } from 'vitest';
import { toDataEnvelope, type DataEnvelope } from '@/tools/common/envelope';
import { dropMatrixText } from '@/tools/common/drop-duplicates';
import matrixFixture from '../fixtures/route-distance-matrix.response.json';

/**
 * Omitting duplicate fields.
 *
 * Unlike coordinate arrays, these are not sent via `_meta`: restoring them needs no value kept
 * by the server.
 */
interface Measure {
  value?: number;
  text?: string;
}

interface Cell {
  distance: Measure;
  duration: Measure;
}

function cells(body: DataEnvelope): Cell[] {
  const rows = body.data.rows as { elements: Cell[] }[];
  return rows.flatMap((row) => row.elements);
}

describe('RDM — strips text from distance and duration', () => {
  const envelope = toDataEnvelope(matrixFixture, 'wrap');
  const dropped = dropMatrixText(envelope);

  it('removes text from every cell', () => {
    const leftovers = cells(dropped).filter(
      (cell) => 'text' in cell.distance || 'text' in cell.duration,
    );
    expect(leftovers).toEqual([]);
  });

  it('keeps value unchanged', () => {
    expect(cells(dropped).map((c) => [c.distance.value, c.duration.value])).toEqual(
      cells(envelope).map((c) => [c.distance.value, c.duration.value]),
    );
  });

  it('does not mutate the original envelope', () => {
    expect(cells(envelope).every((c) => typeof c.distance.text === 'string')).toBe(true);
  });

  it('stripped text can be restored from value', () => {
    for (const cell of cells(envelope)) {
      const metres = cell.distance.value ?? 0;
      const seconds = cell.duration.value ?? 0;
      expect(cell.distance.text).toBe(`${(Math.round(metres / 100) / 10).toFixed(1)} km`);
      expect(cell.duration.text).toBe(`${Math.floor(seconds / 60)} mins`);
    }
  });

  it('returns the original when the response has no text', () => {
    expect(dropMatrixText(dropped)).toBe(dropped);
  });

  it('does nothing for an unknown shape', () => {
    const odd = { header: envelope.header, data: { rows: 'not an array' } } as DataEnvelope;
    expect(dropMatrixText(odd)).toBe(odd);
  });
});
