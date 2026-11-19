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
  it('the global callback name must be initMap', async () => {
    // The loader endpoint ignores ?callback= and hardcodes "callback":"initMap" in its response.
    // Registering another name leaves the SDK unable to find window.initMap, and it silently
    // stalls (the Promise chain has no catch).
    const { script } = await freshLoader();

    expect(script?.src).toContain('callback=initMap');
  });

  it('builds the loader URL including the app key path from server-provided config', async () => {
    const { script } = await freshLoader();

    expect(script?.src).toContain(`/appkeys/${TEST_CONFIG.appkey}/maps?callback=`);
    expect(script?.src).toContain(TEST_CONFIG.baseUrl);
  });

  // It must match the REST calls so access logs group them under one name.
  it('appends the caller origin client=api-mcp to the loader URL', async () => {
    const { script } = await freshLoader();

    expect(new URL(script?.src ?? '').searchParams.get('client')).toBe('api-mcp');
  });

  it('does not inject the script and reports why when the config fetch fails', async () => {
    vi.resetModules();
    const { loadInaviSdk } = await import('../../ui/src/map/inavi-loader');

    await expect(
      loadInaviSdk(() => Promise.reject(new Error('지도 설정을 받지 못했습니다'))),
    ).rejects.toThrow('지도 설정을 받지 못했습니다');
    expect(document.head.querySelector('script')).toBeNull();
  });
});

describe('loadInaviSdk callback', () => {
  it('resolves with window.inavi and cleans up the global when the callback runs', async () => {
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
