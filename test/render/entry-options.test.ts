// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { entryPointSelects, type EntryPointArguments } from '../../ui/src/rail/entry-options';
import { mountMapRail } from '../../ui/src/rail/map-rail';

/**
 * The rail's option row: **entry points** (entry-options.ts).
 *
 * Only `종류` (type) is exposed. There are only a few entrances, so `count` needs no choice.
 */

const ENTRY: EntryPointArguments = { posX: 127.11, posY: 37.4, kind: 'car', count: 5 };

const choose = (value: string) => {
  document.body.innerHTML = '<div id="map-host"></div>';
  const apply = vi.fn();
  mountMapRail(document.getElementById('map-host') as HTMLElement, {
    onStyleChange: () => undefined,
    selects: entryPointSelects(ENTRY, apply),
  });
  document.querySelector<HTMLElement>('[data-rail="panel"]')?.click();

  const field = document.querySelector<HTMLSelectElement>('.option-select');
  if (!field) throw new Error('줄이 없다');
  field.value = value;
  field.dispatchEvent(new Event('change'));
  return apply;
};

describe('entryPointSelects', () => {
  it('only the type can be changed', () => {
    expect(entryPointSelects(ENTRY, vi.fn()).map((select) => select.label)).toEqual(['종류']);
  });

  it('shows the current value as selected, or the tool default (all) when absent', () => {
    expect(entryPointSelects(ENTRY, vi.fn())[0]?.value).toBe('car');
    expect(entryPointSelects({ posX: 127 }, vi.fn())[0]?.value).toBe('all');
  });

  it('swaps only the type and keeps coordinates and count', () => {
    const apply = choose('taxi-building');

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[0]).toEqual({ ...ENTRY, kind: 'taxi-building' });
  });
});
