import { beforeEach, describe, expect, it, vi } from 'vitest';
import { INaviApiError, INaviHttpClient, maskAppkey } from '@/clients/inavi-http.client';

const API_BASE_URL = 'https://test-imaps.inavi.com/maps/v3.0';
const BASE_URL = `${API_BASE_URL}/appkeys/test-appkey`;

function jsonResponse(body: unknown, init?: { ok?: boolean; status?: number }): Response {
  return {
    ok: init?.ok ?? true,
    status: init?.status ?? 200,
    statusText: 'OK',
    json: () => Promise.resolve(body),
  } as Response;
}

const SUCCESS_HEADER = { isSuccessful: true, resultCode: 0, resultMessage: 'Success' };

describe('INaviHttpClient', () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let client: INaviHttpClient;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    client = new INaviHttpClient(API_BASE_URL, 1000);
  });

  describe('get', () => {
    it('calls with the path and query combined', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ header: SUCCESS_HEADER }));

      await client.get('/searches', { query: '판교역', reqcount: 20 });

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      expect(url).toBe(
        `${BASE_URL}/searches?query=%ED%8C%90%EA%B5%90%EC%97%AD&reqcount=20&client=api-mcp`,
      );
      expect(init.method).toBe('GET');
    });

    // The Maps API server counts this project's calls separately from its access logs.
    it('adds the caller source client=api-mcp', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ header: SUCCESS_HEADER }));

      await client.get('/addresses', { posX: 127.1, posY: 37.4 });

      const [url] = fetchMock.mock.calls[0] as [string];
      expect(new URL(url).searchParams.get('client')).toBe('api-mcp');
    });

    it('excludes undefined parameters from the query', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ header: SUCCESS_HEADER }));

      await client.get('/searches', { query: 'a', radius: undefined, spopt: '0' });

      const [url] = fetchMock.mock.calls[0] as [string];
      expect(url).toBe(`${BASE_URL}/searches?query=a&spopt=0&client=api-mcp`);
    });

    it('returns the success response body unchanged', async () => {
      const body = { header: SUCCESS_HEADER, search: { poi: [{ poiid: 1, name1: '판교역' }] } };
      fetchMock.mockResolvedValue(jsonResponse(body));

      await expect(client.get('/searches', { query: 'x' })).resolves.toEqual(body);
    });
  });

  describe('post', () => {
    it('sends the body as JSON and removes undefined fields', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ header: SUCCESS_HEADER }));

      await client.post('/route-normal', {
        option: 'real_traffic',
        startX: 127.1,
        carType: undefined,
      });

      const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
      // The call source goes in the query, not the body: access logs do not record bodies.
      expect(url).toBe(`${BASE_URL}/route-normal?client=api-mcp`);
      expect(init.method).toBe('POST');
      expect(JSON.parse(String(init.body))).toEqual({ option: 'real_traffic', startX: 127.1 });
    });
  });

  describe('error handling', () => {
    // iNavi returns HTTP 200 even for auth failures, so checking the body is the only defense.
    it('throws INaviApiError when header.isSuccessful is false', async () => {
      fetchMock.mockResolvedValue(
        jsonResponse({
          header: { isSuccessful: false, resultCode: 300, resultMessage: 'Authentication Failed' },
        }),
      );

      const error = await client.get('/searches', { query: 'x' }).catch((e: unknown) => e);

      expect(error).toBeInstanceOf(INaviApiError);
      expect(error).toMatchObject({ resultCode: 300, resultMessage: 'Authentication Failed' });
      expect((error as Error).message).toContain('300 - Authentication Failed');
    });

    it('throws on an HTTP error status', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, { ok: false, status: 500 }));

      await expect(client.get('/searches', { query: 'x' })).rejects.toThrow(
        'INAVI Maps API HTTP error: 500',
      );
    });

    it('throws when header is missing', async () => {
      fetchMock.mockResolvedValue(jsonResponse({ search: {} }));

      await expect(client.get('/searches', { query: 'x' })).rejects.toThrow('has no header');
    });

    it('does not expose the app key in error messages', async () => {
      fetchMock.mockResolvedValue(jsonResponse({}, { ok: false, status: 500 }));

      const error = await client.get('/searches', { query: 'x' }).catch((e: unknown) => e);

      expect((error as Error).message).not.toContain('test-appkey');
      expect((error as Error).message).toContain('appkeys/***');
    });
  });
});

describe('maskAppkey', () => {
  it('masks only the app key segment of the URL', () => {
    expect(maskAppkey('https://imaps.inavi.com/maps/v3.0/appkeys/secret123/searches?query=a')).toBe(
      'https://imaps.inavi.com/maps/v3.0/appkeys/***/searches?query=a',
    );
  });
});
