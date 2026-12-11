// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { shouldShowMap } from '../../ui/src/shared/payload';
import { collapseView, renderInto } from '../../ui/src/render-host';

describe('shouldShowMap', () => {
  it('collapses when the server-provided value is false', () => {
    expect(shouldShowMap({ showMap: false })).toBe(false);
  });

  it('draws when true', () => {
    expect(shouldShowMap({ showMap: true })).toBe(true);
  });

  it('keeps the default behavior (shown) when no showMap arrives in either channel', () => {
    expect(shouldShowMap(undefined)).toBe(true);
    expect(shouldShowMap({})).toBe(true);
  });
});

describe('collapseView', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.body.className = '';
    document.body.innerHTML = `
      <div class="layout">
        <div id="map-host"><div id="map"></div></div>
        <div class="panel" id="panel"><div id="summary"></div><ul id="result-list"></ul></div>
        <p id="collapsed-note" hidden>지도 표시 없이 조회한 결과입니다.</p>
      </div>`;
  });

  it('hides the map and leaves just one notice line', () => {
    collapseView();

    // CSS does the shrinking; this only checks the signal (class).
    expect(document.documentElement.classList.contains('collapsed')).toBe(true);
    expect(document.body.classList.contains('collapsed')).toBe(true);
    expect(document.getElementById('collapsed-note')?.hidden).toBe(false);
  });

  it('expands again when a result with display enabled arrives', async () => {
    collapseView();

    // Without a payload it ends at "결과 없음" (no results) without calling the SDK. Only the
    // un-collapse is checked.
    await renderInto(undefined, undefined);

    expect(document.body.classList.contains('collapsed')).toBe(false);
    expect(document.getElementById('collapsed-note')?.hidden).toBe(true);
  });
});
