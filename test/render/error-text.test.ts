// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  CLICKED_POINT,
  DisplayError,
  displayText,
  readResultCode,
  SEARCH_AREA,
  toolErrorText,
  userErrorText,
} from '../../ui/src/host/error-text';
import { renderInto } from '../../ui/src/render-host';

/**
 * Checks that **action hints meant for the model do not leak** into text the template shows.
 *
 * The server appends English hints to failures so the model can read them and pick its next
 * step. Showing that string as is on the user's screen is the regression this test prevents.
 */

/**
 * The actual shape the server sends. The hint from `src/clients/inavi-error.ts` is on the
 * second line.
 */
const SERVER_MESSAGE =
  'INAVI Maps API call failed: 100 - Result Not Found\n' +
  'Nothing matched. Broaden the search or try different wording, then call again.';

function errorResult(text: string) {
  return { content: [{ type: 'text' as const, text }], isError: true };
}

describe('readResultCode', () => {
  it('extracts the result code from the server error message', () => {
    expect(readResultCode(SERVER_MESSAGE)).toBe(100);
  });

  it('undefined when there is no code', () => {
    expect(readResultCode('응답 본문을 읽지 못했습니다.')).toBeUndefined();
  });
});

describe('toolErrorText', () => {
  it('does not put the English hint meant for the model into the user message', () => {
    const text = toolErrorText(errorResult(SERVER_MESSAGE), SEARCH_AREA);

    expect(text).not.toMatch(/Broaden the search/);
    expect(text).not.toMatch(/[A-Za-z]{4,}/);
  });

  it('states that no results (100) is an answer, not a failure', () => {
    // Saying "오류" (error) makes the user think something is broken.
    expect(toolErrorText(errorResult(SERVER_MESSAGE), SEARCH_AREA)).toBe(
      '검색 결과가 존재하지 않습니다.',
    );
  });

  it('words no results differently depending on **where it was asked**', () => {
    // Someone who just clicked the map once cannot be told to "set the area again".
    expect(toolErrorText(errorResult(SERVER_MESSAGE), CLICKED_POINT)).toBe(
      '주소가 존재하지 않습니다. 다른 지점을 클릭해주세요.',
    );
  });

  it('does not copy the raw text even when the code cannot be read', () => {
    const text = toolErrorText(errorResult('Unexpected token < in JSON at position 0'));

    expect(text).not.toMatch(/Unexpected token/);
  });
});

describe('userErrorText', () => {
  it('reports an auth failure as a server configuration problem', () => {
    expect(userErrorText(300)).toMatch(/서버 설정/);
  });

  it('does not suggest retrying when the quota is exhausted', () => {
    const text = userErrorText(302);

    expect(text).toMatch(/한도|모두 썼습니다/);
    expect(text).not.toMatch(/범위를 넓/);
  });

  it('falls back to the code range for codes not in the table and keeps the code', () => {
    expect(userErrorText(672)).toContain('672');
    expect(userErrorText(672)).toMatch(/경로/);
  });

  it('reads as a sentence even without a location name', () => {
    expect(userErrorText(206)).toMatch(/^요청한 곳에서는/);
  });

  it('mentions the location for a code given a location name', () => {
    expect(userErrorText(206, SEARCH_AREA)).toMatch(/^이 영역에서는/);
  });
});

describe('displayText', () => {
  it('does not show the technical cause on screen', () => {
    // Why the map fails to load (CSP, CDN, blob Worker) is an integration issue; the user can do
    // nothing about it.
    const error = new DisplayError(
      '지도를 불러오지 못했습니다. 잠시 뒤 다시 시도해주세요.',
      'INAVI Maps SDK가 15초 안에 준비되지 않았습니다. 호스트가 iframe에 적용하는 CSP를 ' +
        '확인하세요. worker-src blob:',
    );

    expect(displayText(error)).toBe('지도를 불러오지 못했습니다. 잠시 뒤 다시 시도해주세요.');
    // The cause is not discarded: it stays in `message` for the developer tools.
    expect(error.message).toMatch(/worker-src/);
  });

  it('picks the message by code even when raw server failure text is mixed in', () => {
    const error = new Error('INAVI Maps API call failed: 300 - Authentication Failed\nApp key ...');

    expect(displayText(error)).toMatch(/서버 설정/);
    expect(displayText(error)).not.toMatch(/App key/);
  });

  it('uses our own user-facing message as-is', () => {
    expect(displayText(new Error('응답 본문을 읽지 못했습니다.'))).toBe(
      '응답 본문을 읽지 못했습니다.',
    );
  });
});

/**
 * **What appears in the banner, and in what tone.** It must read from text and color alone (it
 * sits on the map), so things that cannot be done get `data-tone="warn"`; CSS tokens pick the
 * color (`--hint-*`).
 */
describe('notice banner over the map', () => {
  beforeEach(() => {
    document.documentElement.className = '';
    document.body.className = '';
    document.body.innerHTML = `
      <div class="layout">
        <div id="map-host"><div id="map"></div></div>
        <div class="panel" id="panel"><div id="summary"></div><ul id="result-list"></ul></div>
        <p id="collapsed-note" hidden></p>
      </div>`;
  });

  it('shows a failure as a user message in the warning style', async () => {
    await renderInto(
      { header: { isSuccessful: false, resultCode: 100, resultMessage: 'Result Not Found' } },
      { kind: 'search' },
    );

    const hint = document.getElementById('map-hint');
    expect(hint?.hidden).toBe(false);
    expect(hint?.textContent).toBe('검색 결과가 존재하지 않습니다.');
    expect(hint?.dataset.tone).toBe('warn');
  });

  it('reports on the screen instead of a banner when the map does not exist yet', async () => {
    // `.status` has inset: 0, so it is shown **instead of the map** (reportProblem in
    // render-host.ts).
    document.getElementById('map')?.remove();

    await renderInto(
      { header: { isSuccessful: false, resultCode: 300, resultMessage: 'auth failed' } },
      { kind: 'search' },
    );

    expect(document.getElementById('map-hint')).toBeNull();
    expect(document.querySelector('.status--error')?.textContent).toMatch(/서버 설정/);
  });
});
