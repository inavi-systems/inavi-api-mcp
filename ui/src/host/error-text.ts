import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js';
import { describeToolError } from './tool-result';

/**
 * Picks the user-facing failure text **by result code**.
 *
 * Error messages from the server carry **action hints for the model** in English, appended by
 * `src/clients/inavi-error.ts`: `...: 100 - Result Not Found\nNothing matched. Broaden
 * the search...`. Those are for the model to choose its next move, not for people, yet the template
 * showed them as-is and English instructions appeared in the strip under the map.
 *
 * **The model-side hints stay as they are**: we measured the model reading them, changing the
 * query and succeeding on retry. Only the template display changes, so **user text is chosen
 * here and nowhere else**.
 *
 * The table lists codes the template actually meets: 1xx/2xx from search/address re-calls
 * (queries.ts), 3xx from any tool. Route 5xx/6xx arrive when drawing model-called results and on
 * option re-calls, so only the categories are listed and the rest fall back by range.
 */

/**
 * **Where the lookup came from.** The same code needs different wording: a person who clicked the
 * map once cannot be told to "reset the area" on no result (`100`). The caller picks this pair.
 */
export interface ErrorPlace {
  /** Name substituted for `{where}`. */
  where: string;
  /** Text for no result (`100`). */
  empty: string;
}

/**
 * Searching within the map area (search this area again).
 *
 * **Only say nothing was found.** Adding "please reset the area" made it wrap mid-word in the
 * narrow strip at the bottom right. The pill button already says what to do.
 */
export const SEARCH_AREA: ErrorPlace = {
  where: '이 영역',
  empty: '검색 결과가 존재하지 않습니다.',
};

/** Clicking a single point on the map (a spot picked while building a route). */
export const CLICKED_POINT: ErrorPlace = {
  where: '그 지점',
  empty: '주소가 존재하지 않습니다. 다른 지점을 클릭해주세요.',
};

/**
 * User text per code. `{where}` is replaced by what was searched.
 *
 * No result (`100`) is not here: the wording differs per place, so `ErrorPlace.empty` holds it.
 */
const USER_TEXT: Record<number, string> = {
  101: '요청 값이 올바르지 않아 조회하지 못했습니다.',
  102: 'INAVI Maps 서버가 잠시 응답하지 못했습니다. 다시 시도해 보세요.',

  201: '검색할 수 없는 지역입니다.',
  202: '좌표가 대한민국 범위를 벗어났습니다.',
  204: '쓸 수 없는 검색어입니다.',
  205: '{where}에서는 찾은 결과가 없습니다. 더 넓은 행정구역으로 찾아 보세요.',
  206: '{where}에서는 찾은 결과가 없습니다. 범위를 넓혀 보세요.',
  207: '그 분류로는 {where}에서 찾은 결과가 없습니다.',
  208: '이 자리는 주변 검색만 할 수 있습니다.',

  300: 'API Key 인증에 실패했습니다. 서버 설정을 확인해야 합니다.',
  301: '허용되지 않은 요청 경로입니다. 서버 설정을 확인해야 합니다.',
  302: '오늘 쓸 수 있는 호출을 모두 썼습니다. 내일 다시 시도해 주세요.',

  400: '요청 형식이 올바르지 않습니다.',
  401: '인증이 필요합니다. 서버 설정을 확인해야 합니다.',
  403: '이 기능을 쓸 권한이 없습니다. 서버 설정을 확인해야 합니다.',
  404: '없는 API입니다. 서버 설정을 확인해야 합니다.',
  500: 'INAVI Maps 서버에서 오류가 났습니다. 다시 시도해 보세요.',

  501: '경로를 찾지 못했습니다. 출발지나 도착지를 도로 가까운 곳으로 옮겨 보세요.',
  505: '경로를 찾지 못했습니다. 출발지나 도착지를 도로 가까운 곳으로 옮겨 보세요.',
  537: '탐색할 수 있는 거리를 넘었습니다. 구간을 나눠 찾아 보세요.',
  543: '도착지가 섬이라 자동차 경로가 없습니다.',
  544: '출발지나 도착지가 섬이라 경로를 만들 수 없습니다.',
  691: '탐색이 오래 걸려 멈췄습니다. 지점 수를 줄여 보세요.',
};

/** When no place is given, as when drawing a model-called result: the tool is unknown. */
const DEFAULT_PLACE: ErrorPlace = { where: '요청한 곳', empty: SEARCH_AREA.empty };

/**
 * User text for a result code.
 *
 * Unknown codes **never copy the raw message**, since it carries hints meant for the model.
 * The code is included instead, so there is something to point to when asking for support.
 */
export function userErrorText(code: number | undefined, place = DEFAULT_PLACE): string {
  if (code === undefined) return '요청을 처리하지 못했습니다.';
  if (code === NOT_FOUND) return place.empty;

  const known = USER_TEXT[code];
  if (known) return known.replace('{where}', place.where);

  // Route/optimization/matrix failures come in many kinds, but the user's next step is the same.
  if (code >= 500) return `경로를 찾지 못했습니다. (코드 ${code})`;
  if (code >= 400) return `요청이 거절됐습니다. (코드 ${code})`;
  if (code >= 300) return `서버 설정을 확인해야 합니다. (코드 ${code})`;
  return `조회하지 못했습니다. (코드 ${code})`;
}

/** Code iNavi returns for "nothing found". Not a breakage but **an answer that nothing exists**. */
const NOT_FOUND = 100;

/** Picks the result code out of a server error message (`INAVI Maps API ...: 100 - ...`). */
export function readResultCode(message: string): number | undefined {
  const matched = /call failed:\s*(\d+)/.exec(message);
  return matched ? Number(matched[1]) : undefined;
}

/**
 * A failed tool result as one sentence **for the user to read**.
 *
 * `describeToolError` returns the raw text; that is for logs and the model, while
 * this function picks what goes on screen.
 */
export function toolErrorText(result: CallToolResult, place = DEFAULT_PLACE): string {
  return userErrorText(readResultCode(describeToolError(result)), place);
}

/**
 * An error that carries the user-facing text and **the technical cause separately**.
 *
 * The map SDK failing to load is always an integration issue, like host CSP, CDN blocking or blob
 * Workers. That explanation is **a value to keep, not one for the user to read**:
 * only `userText` goes on screen, and the cause stays in `message` for developer tools.
 */
export class DisplayError extends Error {
  constructor(
    readonly userText: string,
    detail: string,
  ) {
    super(detail);
    this.name = 'DisplayError';
  }
}

/**
 * A caught exception as **one sentence to show on screen**.
 *
 * A `DisplayError` uses its chosen text; a raw server failure uses text chosen by code. Anything
 * else was thrown by us and is already user text (`queries.ts`, `dom.ts`).
 */
export function displayText(error: unknown): string {
  if (error instanceof DisplayError) return error.userText;
  if (!(error instanceof Error)) return '요청을 처리하지 못했습니다.';

  const code = readResultCode(error.message);
  return code === undefined ? error.message : userErrorText(code);
}
