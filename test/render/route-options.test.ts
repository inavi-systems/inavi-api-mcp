// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import {
  routeOptionSelects,
  walkingOptionSelects,
  type RouteArguments,
  type WalkingArguments,
} from '../../ui/src/rail/route-options';
import { mountMapRail } from '../../ui/src/rail/map-rail';

/**
 * The rail's option row: **car routes** (route-options.ts).
 *
 * Split the same way as unified search. Origin, destination and waypoints are
 * required, so they go `대화로` (to the conversation); only search criteria and vehicle type
 * change here.
 */

const ROUTE: RouteArguments = {
  startX: 127.11,
  startY: 37.4,
  endX: 127.02,
  endY: 37.49,
  option: 'free_road',
  carType: 3,
};

const mount = (selects = routeOptionSelects(ROUTE, () => undefined)) => {
  document.body.innerHTML = '<div id="map-host"></div>';
  mountMapRail(document.getElementById('map-host') as HTMLElement, {
    onStyleChange: () => undefined,
    selects,
  });
  document.querySelector<HTMLElement>('[data-rail="panel"]')?.click();
};

const choose = (option: string, value: string) => {
  const field = [...document.querySelectorAll<HTMLSelectElement>('.option-select')].find(
    (select) => select.previousElementSibling?.textContent === option,
  );
  if (!field) throw new Error(`없는 줄: ${option}`);
  field.value = value;
  field.dispatchEvent(new Event('change'));
};

describe('routeOptionSelects', () => {
  it('only the search criterion and vehicle type can be changed', () => {
    expect(routeOptionSelects(ROUTE, vi.fn()).map((select) => select.label)).toEqual([
      '탐색',
      '차종',
    ]);
  });

  it('shows the current value as selected', () => {
    const [search, car] = routeOptionSelects(ROUTE, vi.fn());

    expect(search?.value).toBe('free_road');
    expect(car?.value).toBe('3');
  });

  it('shows the tool default as selected when absent from the arguments', () => {
    const [search, car] = routeOptionSelects({ startX: 127 }, vi.fn());

    expect(search?.value).toBe('default');
    expect(car?.value).toBe('1');
  });

  it('keeps origin and destination and swaps only the options', () => {
    const apply = vi.fn();
    mount(routeOptionSelects(ROUTE, apply));

    choose('탐색', 'highway');

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[0]).toMatchObject({
      startX: 127.11,
      endY: 37.49,
      option: 'highway',
      carType: 3,
    });
  });

  it('passes vehicle type as a number — the tool accepts a number', () => {
    const apply = vi.fn();
    mount(routeOptionSelects(ROUTE, apply));

    choose('차종', '6');

    expect(apply.mock.calls[0]?.[0]).toMatchObject({ carType: 6 });
  });

  it('labels point to their own fields even with two rows', () => {
    // Duplicate ids would make clicking a label open the wrong field.
    mount();

    const ids = [...document.querySelectorAll<HTMLSelectElement>('.option-select')].map(
      (select) => select.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
  });
});

/**
 * Walking. Its options differ from cars, so it has its own row (walking.tool.ts).
 */
const WALK: WalkingArguments = {
  startX: 127.11,
  startY: 37.4,
  endX: 127.1,
  endY: 37.41,
  mode: 'pm',
  option: 'easy',
};

describe('walkingOptionSelects', () => {
  it('only the travel mode and search criterion can be changed', () => {
    expect(walkingOptionSelects(WALK, vi.fn()).map((select) => select.label)).toEqual([
      '이동',
      '탐색',
    ]);
  });

  it('shows the current value as selected', () => {
    const [mode, option] = walkingOptionSelects(WALK, vi.fn());

    expect(mode?.value).toBe('pm');
    expect(option?.value).toBe('easy');
  });

  it('shows the tool default as selected when absent from the arguments', () => {
    const [mode, option] = walkingOptionSelects({ startX: 127 }, vi.fn());

    expect(mode?.value).toBe('walk');
    expect(option?.value).toBe('recommended');
  });

  it('travel mode has only the two values the tool accepts — bicycles are included in pm', () => {
    const [mode] = walkingOptionSelects(WALK, vi.fn());

    expect(mode?.choices.map((choice) => choice.value)).toEqual(['walk', 'pm']);
  });

  it('keeps origin and destination and swaps only the options', () => {
    const apply = vi.fn();
    mount(walkingOptionSelects(WALK, apply));

    choose('탐색', 'main_road');

    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[0]).toMatchObject({
      startX: 127.11,
      endY: 37.41,
      mode: 'pm',
      option: 'main_road',
    });
  });

  it('changing the travel mode keeps the search criterion', () => {
    const apply = vi.fn();
    mount(walkingOptionSelects(WALK, apply));

    choose('이동', 'walk');

    expect(apply.mock.calls[0]?.[0]).toMatchObject({ mode: 'walk', option: 'easy' });
  });
});
