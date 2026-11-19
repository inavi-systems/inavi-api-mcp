// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MapConfig } from '../../ui/src/map/inavi-loader';

const TEST_CONFIG: MapConfig = {
  baseUrl: 'https://test-imaps.example/maps/v3.0',
  appkey: 'test-appkey',
};

/**
 * The loader caches its Promise at module level, so each test imports it fresh.
 * Map config normally comes from a server tool (get_map_config); here it is injected instead,
 * since what is being verified is "what got injected".
 *
 * happy-dom tries to actually fetch the injected <script> and fires an error event, so that
 * rejection is swallowed.
 */
async function freshLoader(config: MapConfig = TEST_CONFIG) {
  vi.resetModules();
  const { loadInaviSdk } = await import('../../ui/src/map/inavi-loader');
  const promise = loadInaviSdk(() => Promise.resolve(config)).catch(() => undefined);

  // The config lookup takes one await, so the script is injected on the next tick.
  await Promise.resolve();
  return { promise, script: document.head.querySelector('script') };
}

beforeEach(() => {
  document.head.innerHTML = '';
});

afterEach(() => {
  Reflect.deleteProperty(window, 'initMap');
  Reflect.deleteProperty(window, 'inavi');
});

describe('loadInaviSdk', () => {
  it('전역 콜백 이름은 반드시 initMap이어야 한다', async () => {
    // The loader endpoint ignores ?callback= and hardcodes "callback":"initMap" in its response.
    // Registering another name leaves the SDK unable to find window.initMap, and it silently
    // stalls (the Promise chain has no catch).
    const { script } = await freshLoader();

    expect(script?.src).toContain('callback=initMap');
  });

  it('서버에서 받은 설정으로 앱키 경로를 포함한 로더 URL을 만든다', async () => {
    const { script } = await freshLoader();

    expect(script?.src).toContain(`/appkeys/${TEST_CONFIG.appkey}/maps?callback=`);
    expect(script?.src).toContain(TEST_CONFIG.baseUrl);
  });

  // It must match the REST calls so access logs group them under one name.
  it('로더 URL에 호출 출처 client=api-mcp를 붙인다', async () => {
    const { script } = await freshLoader();

    expect(new URL(script?.src ?? '').searchParams.get('client')).toBe('api-mcp');
  });

  it('설정 조회가 실패하면 스크립트를 주입하지 않고 그 이유를 알린다', async () => {
    vi.resetModules();
    const { loadInaviSdk } = await import('../../ui/src/map/inavi-loader');

    await expect(
      loadInaviSdk(() => Promise.reject(new Error('지도 설정을 받지 못했습니다'))),
    ).rejects.toThrow('지도 설정을 받지 못했습니다');
    expect(document.head.querySelector('script')).toBeNull();
  });
});

describe('loadInaviSdk 콜백', () => {
  it('콜백이 실행되면 window.inavi로 resolve하고 전역을 정리한다', async () => {
    vi.resetModules();
    const { loadInaviSdk } = await import('../../ui/src/map/inavi-loader');
    const sdk = { maps: {} };
    Reflect.set(window, 'inavi', sdk);

    // If window.inavi already exists, it resolves at once with no config lookup or script.
    await expect(loadInaviSdk(() => Promise.reject(new Error('불려서는 안 된다')))).resolves.toBe(
      sdk,
    );
  });
});
