// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { matrixOptionSelects, type MatrixArguments } from '../../ui/src/rail/matrix-options';
import { mountMapRail } from '../../ui/src/rail/map-rail';

/**
 * The rail's option row: **distance matrix** (matrix-options.ts).
 *
 * Only `교통` (traffic) is exposed. Vehicle specs are numbers and cannot be an option row.
 */

const MATRIX: MatrixArguments = {
  points: [
    { x: 127.11, y: 37.4 },
    { x: 127.12, y: 37.38 },
  ],
  carWeight: 12000,
};

const choose = (args: MatrixArguments, value: string) => {
  document.body.innerHTML = '<div id="map-host"></div>';
  const apply = vi.fn();
  mountMapRail(document.getElementById('map-host') as HTMLElement, {
    onStyleChange: () => undefined,
    selects: matrixOptionSelects(args, apply),
  });
  document.querySelector<HTMLElement>('[data-rail="panel"]')?.click();

  const field = document.querySelector<HTMLSelectElement>('.option-select');
  if (!field) throw new Error('줄이 없다');
  field.value = value;
  field.dispatchEvent(new Event('change'));
  return apply;
};

describe('matrixOptionSelects', () => {
  it('only traffic can be changed', () => {
    expect(matrixOptionSelects(MATRIX, vi.fn()).map((select) => select.label)).toEqual(['교통']);
  });

  it('shows the tool default (not applied) as selected when absent from the arguments', () => {
    expect(matrixOptionSelects(MATRIX, vi.fn())[0]?.value).toBe('off');
    expect(matrixOptionSelects({ ...MATRIX, traffic: true }, vi.fn())[0]?.value).toBe('on');
  });

  it('keeps points and vehicle specs and swaps only traffic as a boolean', () => {
    const apply = choose(MATRIX, 'on');

    expect(apply.mock.calls[0]?.[0]).toEqual({ ...MATRIX, traffic: true });
  });

  it('sends false when switched back to not applied', () => {
    const apply = choose({ ...MATRIX, traffic: true }, 'off');

    expect(apply.mock.calls[0]?.[0]).toMatchObject({ traffic: false });
  });
});
