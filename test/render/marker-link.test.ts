// @vitest-environment happy-dom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clusterThresholds } from '../../ui/src/render/cluster';
import { createPinElement } from '../../ui/src/render/pin';
import {
  focusFromMap,
  focusZoom,
  highlight,
  linkMarkersToList,
  resetMarkerLinks,
} from '../../ui/src/panel/marker-link';

describe('focusZoom (목록을 눌렀을 때 당겨 볼 배율)', () => {
  it('멀리서 보고 있으면 건물이 구분되는 정도로 당긴다', () => {
    // Just centering it does not single out the pin when results are bunched.
    expect(focusZoom(13)).toBeGreaterThan(13);
    expect(focusZoom(15)).toBe(focusZoom(13));
  });

  it('이미 더 당겨 봤으면 그대로 둔다 — 눌렀더니 멀어지면 안 된다', () => {
    expect(focusZoom(19)).toBe(19);
  });
});

describe('clusterThresholds (뭉친 개수 → 단계)', () => {
  // `steps` takes **the percentage of all markers clustered**, not a count. The SDK default
  // assumes hundreds of markers, so in a 47-marker result even a cluster of 7 exceeded 10% and
  // all fell into the same step; that is why they all looked the same size.
  it('마커 수에 맞춰 문턱을 되돌린다', () => {
    const steps = clusterThresholds(47);

    expect(steps).toHaveLength(4);
    // 20 or more is the largest step. 20 of 47 is about 43%.
    expect(steps[0]).toBeCloseTo(20 / 47, 5);
    expect(steps[3]).toBeCloseTo(2 / 47, 5);
  });

  it('내림차순을 지킨다 — 마커가 적어 문턱이 겹쳐도', () => {
    for (const total of [2, 3, 6, 12, 47, 100]) {
      const steps = clusterThresholds(total);
      const descending = steps.every(
        (step, index) => index === 0 || step < (steps[index - 1] ?? 1),
      );

      expect({ total, descending, inRange: steps.every((s) => s > 0 && s < 1) }).toEqual({
        total,
        descending: true,
        inRange: true,
      });
    }
  });
});

describe('목록 ↔ 마커 잇기', () => {
  const buildList = (count: number) => {
    const list = document.createElement('ul');
    list.innerHTML = Array.from(
      { length: count },
      (_, i) => `<li class="result-item">${i}</li>`,
    ).join('');
    document.body.append(list);
    return list;
  };

  beforeEach(() => {
    document.body.innerHTML = '';
    resetMarkerLinks();
  });

  it('핀 수와 항목 수가 같을 때만 잇는다', () => {
    createPinElement('1', '#000');
    createPinElement('2', '#000');

    expect(linkMarkersToList(buildList(2))).toBe(true);

    resetMarkerLinks();
    createPinElement('1', '#000');
    // When the list is metrics, as for routes and matrices, rows do not pair with pins. Do not
    // point at the wrong pin.
    expect(linkMarkersToList(buildList(3))).toBe(false);
  });

  it('한쪽을 가리키면 양쪽이 함께 도드라진다', () => {
    const pins = [createPinElement('1', '#000'), createPinElement('2', '#000')];
    const list = buildList(2);
    linkMarkersToList(list);

    highlight(1, 'list');

    const items = [...list.querySelectorAll('.result-item')];
    expect(pins[1]?.classList.contains('is-linked')).toBe(true);
    expect(items[1]?.classList.contains('is-linked')).toBe(true);
    expect(pins[0]?.classList.contains('is-linked')).toBe(false);

    highlight(undefined, 'list');
    expect(pins[1]?.classList.contains('is-linked')).toBe(false);
  });

  it('목록을 누르면 지도가 그 마커로 간다', () => {
    const focused: unknown[] = [];
    createPinElement('1', '#000');
    createPinElement('2', '#000');
    const list = buildList(2);

    linkMarkersToList(list, {
      positions: [
        [127.1, 37.4],
        [127.2, 37.5],
      ],
      focusOnMap: (position) => focused.push(position),
      revealList: () => undefined,
    });

    [...list.querySelectorAll<HTMLElement>('.result-item')][1]?.click();

    expect(focused).toEqual([[127.2, 37.5]]);
  });

  it('마커를 누르면 접힌 목록을 펼쳐 그 줄을 보여 준다', () => {
    let revealed = 0;
    const pins = [createPinElement('1', '#000'), createPinElement('2', '#000')];
    const list = buildList(2);

    linkMarkersToList(list, {
      positions: [
        [127.1, 37.4],
        [127.2, 37.5],
      ],
      focusOnMap: () => undefined,
      revealList: () => {
        revealed += 1;
      },
    });

    pins[0]?.click();

    expect(revealed).toBe(1);
    expect([...list.querySelectorAll('.result-item')][0]?.classList.contains('is-linked')).toBe(
      true,
    );
  });

  it('지도 쪽에서 불러도 목록을 펼쳐 그 줄을 가리킨다', () => {
    // The clusterer places **clones** of icon nodes, so listeners on the original pins never
    // fire. Renderers using clusters call this path from clusterer events (render/search.ts).
    let revealed = 0;
    createPinElement('1', '#000');
    createPinElement('2', '#000');
    const list = buildList(2);

    linkMarkersToList(list, {
      positions: [
        [127.1, 37.4],
        [127.2, 37.5],
      ],
      focusOnMap: () => undefined,
      revealList: () => {
        revealed += 1;
      },
    });

    focusFromMap(1);

    expect(revealed).toBe(1);
    expect([...list.querySelectorAll('.result-item')][1]?.classList.contains('is-linked')).toBe(
      true,
    );
  });

  it('목록에 마우스를 올리면 **화면에 있는** 마커가 켜진다', () => {
    // In clustered results the clusterer puts **clones** of icons on the map. Highlighting only
    // the originals we held changed nothing on screen (only the other direction
    // worked).
    const pins = [createPinElement('1', '#000'), createPinElement('2', '#000')];
    const list = buildList(2);
    linkMarkersToList(list);

    // What is on the map is the clone. The original is attached nowhere.
    const onMap = pins.map((pin) => pin.cloneNode(true) as HTMLElement);
    onMap.forEach((clone) => document.body.append(clone));

    const items = [...list.querySelectorAll<HTMLElement>('.result-item')];
    items[1]?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));

    expect(onMap[1]?.classList.contains('is-linked')).toBe(true);
    expect(onMap[0]?.classList.contains('is-linked')).toBe(false);
  });

  it('마커에 마우스를 올리면 목록이 따라 켜지고 그 줄로 굴러간다', () => {
    // Only highlighting it leaves rows outside the visible list unnoticed, which reads as "the
    // list does not react to hovering a marker" (other map tools work both ways).
    const pins = [createPinElement('1', '#000'), createPinElement('2', '#000')];
    const list = buildList(2);
    const items = [...list.querySelectorAll<HTMLElement>('.result-item')];
    const scrolled = vi.fn();
    items.forEach((item) => {
      item.scrollIntoView = scrolled;
    });
    linkMarkersToList(list);

    pins[1]?.dispatchEvent(new MouseEvent('mouseenter'));

    expect(items[1]?.classList.contains('is-linked')).toBe(true);
    expect(scrolled).toHaveBeenCalledOnce();
  });
});
