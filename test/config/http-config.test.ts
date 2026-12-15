import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadHttpConfig, loadStdioConfig } from '@/config/env.config';

const REQUIRED = {
  MCP_PUBLIC_URL: 'https://mcp.example.com/mcp',
  OAUTH_ISSUER: 'https://auth.example.com/oauth',
  APP_KEY_LOOKUP_URL: 'https://lookup.example.com/apps/{applicationId}/key',
  APP_KEY_LOOKUP_AUTH_HEADER: 'X-Test-Auth',
  APP_KEY_LOOKUP_API_KEY: 'test-lookup-key',
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('loadHttpConfig', () => {
  it('applies defaults and derives the JWKS URL from the issuer', () => {
    const config = loadHttpConfig(REQUIRED);

    expect(config.server).toEqual({ port: 3100, host: '127.0.0.1' });
    expect(config.resourceUrl.href).toBe('https://mcp.example.com/mcp');
    expect(config.oauth.jwksUrl.href).toBe('https://auth.example.com/oauth/jwks');
    expect(config.appKeyLookup).toMatchObject({ cacheSeconds: 60, cacheMaxEntries: 10_000 });
    expect(config.alert).toEqual({ webhookUrl: undefined, environment: 'LOCAL' });
  });

  it('reads explicit values and treats blank optional values as unset', () => {
    const config = loadHttpConfig({
      ...REQUIRED,
      MCP_PORT: '4100',
      MCP_HOST: '0.0.0.0',
      OAUTH_JWKS_URL: 'http://127.0.0.1:3200/oauth/jwks',
      APP_KEY_CACHE_SECONDS: '30',
      APP_KEY_CACHE_MAX_ENTRIES: '50',
      ALERT_WEBHOOK_URL: ' ',
      ALERT_ENVIRONMENT: 'DEV',
    });

    expect(config.server).toEqual({ port: 4100, host: '0.0.0.0' });
    expect(config.oauth.jwksUrl.href).toBe('http://127.0.0.1:3200/oauth/jwks');
    expect(config.appKeyLookup).toMatchObject({ cacheSeconds: 30, cacheMaxEntries: 50 });
    expect(config.alert).toEqual({ webhookUrl: undefined, environment: 'DEV' });
  });

  it.each(Object.keys(REQUIRED))('fails without %s', (name) => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const source: Record<string, string> = { ...REQUIRED };
    delete source[name];

    expect(() => loadHttpConfig(source)).toThrow('HTTP environment variables');
  });

  it('fails when the lookup URL has no {applicationId} placeholder', () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(() =>
      loadHttpConfig({ ...REQUIRED, APP_KEY_LOOKUP_URL: 'https://lookup.example.com/key' }),
    ).toThrow();
  });
});

describe('loadStdioConfig', () => {
  it('requires INAVI_APPKEY', () => {
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);

    expect(loadStdioConfig({ INAVI_APPKEY: 'k' })).toEqual({ appKey: 'k' });
    expect(() => loadStdioConfig({})).toThrow('stdio environment variables');
  });
});
