import type { InaviNamespace } from './inavi';
import { app } from '../host/app-instance';
import { describeToolError, readToolBody } from '../host/tool-result';
import { DisplayError } from '../host/error-text';

/** Values needed to call the iNavi Web SDK loader. Returned by the server's `get_map_config`. */
export interface MapConfig {
  baseUrl: string;
  appkey: string;
}

export type MapConfigLoader = () => Promise<MapConfig>;

/** Server tool callable only by the template (src/tools/app/app.tool.ts). */
const MAP_CONFIG_TOOL = 'get_map_config';

/**
 * Must be `initMap`.
 *
 * The `?callback=` query parameter is ignored: the loader endpoint hardcodes `"callback":"initMap"`
 * in its response (same whatever you send). Registering another name makes the loader fail to
 * find `window.initMap`, throw inside a Promise chain with no catch, and silently stop.
 */
const READY_CALLBACK = 'initMap';

/**
 * Query value identifying maps opened from this server. Same value as the REST calls
 * (`CLIENT_QUERY` in `src/clients/inavi-http.client.ts`). Lets access logs count usage separately.
 */
const CLIENT_TAG = 'api-mcp';

/** How long to wait after the bootstrap loader arrives for the SDK to call the ready callback. */
const READY_TIMEOUT_MS = 15_000;

/**
 * The one sentence shown on screen. **No technical cause mixed in.**
 *
 * A map failing to load is always an integration issue like CSP or CDN blocking, which the user
 * cannot fix. The cause stays in `DisplayError`'s `message`, visible in developer tools.
 */
const LOAD_FAILED_TEXT = '지도를 불러오지 못했습니다. 잠시 뒤 다시 시도해주세요.';

const CSP_HINT =
  '호스트가 iframe에 적용하는 CSP를 확인하세요. ' +
  '지도 SDK는 API 도메인과 리소스 CDN(예: https://timbase.inavi.com) 양쪽을 모두 사용하고, ' +
  '벡터 타일 렌더링에 blob Worker가 필요합니다(worker-src blob:).';

let loadPromise: Promise<InaviNamespace> | undefined;
let configPromise: Promise<MapConfig> | undefined;

/**
 * Fetches the map config from the server.
 *
 * Asked from the server so the app key is not baked into the template HTML. It is cached in a
 * module variable so repeated tool results trigger only one call.
 */
export async function loadMapConfigFromServer(): Promise<MapConfig> {
  configPromise ??= (async () => {
    if (!app.getHostCapabilities()?.serverTools) {
      throw new DisplayError(
        LOAD_FAILED_TEXT,
        '호스트가 템플릿의 서버 도구 호출을 지원하지 않습니다(hostCapabilities.serverTools 없음). ' +
          `지도 설정(${MAP_CONFIG_TOOL})을 받아올 수 없어 지도를 그릴 수 없습니다.`,
      );
    }

    const result = await app.callServerTool({ name: MAP_CONFIG_TOOL, arguments: {} });
    if (result.isError) {
      throw new DisplayError(
        LOAD_FAILED_TEXT,
        `${MAP_CONFIG_TOOL} 호출이 실패했습니다: ${describeToolError(result)}`,
      );
    }

    const config = readMapConfig(readToolBody(result));
    if (!config) {
      throw new DisplayError(
        LOAD_FAILED_TEXT,
        `${MAP_CONFIG_TOOL} 응답에서 baseUrl/appkey를 찾지 못했습니다.`,
      );
    }
    return config;
  })();

  try {
    return await configPromise;
  } catch (error) {
    // Caching a failed Promise would make every later tool result hit the same error forever.
    configPromise = undefined;
    throw error;
  }
}

function readMapConfig(value: unknown): MapConfig | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const { baseUrl, appkey } = value as Partial<MapConfig>;
  if (typeof baseUrl !== 'string' || typeof appkey !== 'string') return undefined;
  return { baseUrl, appkey };
}

/**
 * Loads the iNavi Web JS SDK by injecting it dynamically.
 *
 * The SDK signals readiness through a global `?callback=` style callback. A static `<script src>`
 * in the HTML, being a classic script, runs before the deferred module script, so the callback
 * would be invoked before it is defined. So the module code injects it directly.
 *
 * @param loadConfig How to obtain the map config. Defaults to calling the server's template-only
 * tool.
 */
export function loadInaviSdk(
  loadConfig: MapConfigLoader = loadMapConfigFromServer,
): Promise<InaviNamespace> {
  loadPromise ??= injectSdk(loadConfig).catch((error: unknown) => {
    // Do not cache failures here either. One shaky config fetch must not block drawing forever.
    loadPromise = undefined;
    throw error;
  });

  return loadPromise;
}

async function injectSdk(loadConfig: MapConfigLoader): Promise<InaviNamespace> {
  if (window.inavi) return window.inavi;

  const { baseUrl, appkey } = await loadConfig();

  return new Promise<InaviNamespace>((resolve, reject) => {
    if (window.inavi) {
      resolve(window.inavi);
      return;
    }

    // Sometimes the bootstrap loader succeeds but the SDK itself never becomes ready
    // (CDN resources blocked, renderer init failing because blob Workers are blocked, etc.).
    const timer = setTimeout(() => {
      reject(
        new DisplayError(
          LOAD_FAILED_TEXT,
          `INAVI Maps SDK가 ${READY_TIMEOUT_MS / 1000}초 안에 준비되지 않았습니다. ${CSP_HINT}`,
        ),
      );
    }, READY_TIMEOUT_MS);

    Reflect.set(window, READY_CALLBACK, () => {
      clearTimeout(timer);
      Reflect.deleteProperty(window, READY_CALLBACK);
      if (window.inavi) {
        resolve(window.inavi);
      } else {
        reject(
          new DisplayError(
            LOAD_FAILED_TEXT,
            'INAVI Maps SDK 로드 콜백은 실행됐지만 window.inavi가 없습니다.',
          ),
        );
      }
    });

    const script = document.createElement('script');
    script.type = 'text/javascript';
    script.src = `${baseUrl}/appkeys/${appkey}/maps?callback=${READY_CALLBACK}&client=${CLIENT_TAG}`;
    script.onerror = () => {
      clearTimeout(timer);
      reject(
        new DisplayError(
          LOAD_FAILED_TEXT,
          `INAVI Maps SDK 로더를 불러오지 못했습니다 (${baseUrl}). ` +
            `API Key가 유효한지 확인하고, ${CSP_HINT}`,
        ),
      );
    };
    document.head.appendChild(script);
  });
}
