import { config } from '@/config/env.config';
import { appKeyContext, type AppKeyContext } from '@/context/app-key.context';
import { logger } from '@/utils/logger';
import { adviseError, type INaviErrorKind } from '@/clients/inavi-error';
import type { INaviBaseResponse, QueryValue } from '@/types/inavi-api.types';

/**
 * Error carrying the failure header returned by iNavi as is.
 *
 * **Keeps the original message and appends an action hint.** The raw message alone leaves the
 * model with nothing to do.
 */
export class INaviApiError extends Error {
  readonly kind: INaviErrorKind;
  readonly hint: string;

  constructor(
    readonly resultCode: number,
    readonly resultMessage: string,
  ) {
    const { kind, hint } = adviseError(resultCode);
    super(`INAVI Maps API call failed: ${resultCode} - ${resultMessage}\n${hint}`);
    this.name = 'INaviApiError';
    this.kind = kind;
    this.hint = hint;
  }
}

/**
 * Query parameter identifying calls made by this server.
 *
 * It ends up in access logs with the query string, so calls from this project can be counted per
 * app key and path. It is a query parameter rather than a header because the map SDK loader is a
 * `<script src>` and cannot send headers; `ui/src/map/inavi-loader.ts` attaches the same value.
 * Verified that adding an unknown parameter does not change GET, POST, or loader responses
 * (2026-10-20).
 */
const CLIENT_QUERY = { client: 'api-mcp' } as const;

/**
 * Shared HTTP client for the iNavi Maps Open API.
 *
 * This API carries authentication in the URL path (`/appkeys/{APPKEY}/...`), not a header, and
 * even authentication failures and bad requests come back as **HTTP 200**. The status code alone
 * cannot tell success, so `header.isSuccessful` in the body must always be checked.
 */
export class INaviHttpClient {
  constructor(
    private readonly baseUrl: string = config.inavi.baseUrl,
    private readonly timeoutMs: number = config.inavi.timeoutMs,
    private readonly appKeys: AppKeyContext = appKeyContext,
  ) {}

  async get<T extends INaviBaseResponse>(
    path: string,
    query: Record<string, QueryValue>,
  ): Promise<T> {
    const url = `${this.keyedBaseUrl()}${path}?${toQueryString({ ...query, ...CLIENT_QUERY })}`;
    return this.request<T>(url, { method: 'GET' });
  }

  async post<T extends INaviBaseResponse>(path: string, body: Record<string, unknown>): Promise<T> {
    return this.request<T>(`${this.keyedBaseUrl()}${path}?${toQueryString(CLIENT_QUERY)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(stripUndefined(body)),
    });
  }

  /**
   * Resolved per call, not at construction: in remote mode each request carries the key of the
   * app its token selected.
   */
  private keyedBaseUrl(): string {
    return `${this.baseUrl}/appkeys/${encodeURIComponent(this.appKeys.current())}`;
  }

  private async request<T extends INaviBaseResponse>(url: string, init: RequestInit): Promise<T> {
    const safeUrl = maskAppkey(url);
    logger.log('info', { message: 'INAVI Maps API request', url: safeUrl, method: init.method });

    const response = await fetch(url, { ...init, signal: AbortSignal.timeout(this.timeoutMs) });

    if (!response.ok) {
      throw new Error(
        `INAVI Maps API HTTP error: ${response.status} ${response.statusText} (${safeUrl})`,
      );
    }

    const data = (await response.json()) as T;

    if (!data.header) {
      throw new Error(`INAVI Maps API response has no header (${safeUrl})`);
    }
    if (!data.header.isSuccessful) {
      const error = new INaviApiError(data.header.resultCode, data.header.resultMessage);
      logger.log('error', {
        message: 'INAVI Maps API returned a failure',
        url: safeUrl,
        resultCode: error.resultCode,
        resultMessage: error.resultMessage,
        kind: error.kind,
      });
      throw error;
    }

    logger.log('info', { message: 'INAVI Maps API response received', url: safeUrl });
    return data;
  }
}

/** Builds a query string, skipping `undefined` values. */
function toQueryString(query: Record<string, QueryValue>): string {
  const params = new URLSearchParams();
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined) {
      params.set(key, String(value));
    }
  });
  return params.toString();
}

function stripUndefined(body: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(body).filter(([, value]) => value !== undefined));
}

/** The app key is a credential. Mask it so it never appears verbatim in logs or error messages. */
export function maskAppkey(url: string): string {
  return url.replace(/\/appkeys\/[^/?]+/, '/appkeys/***');
}

export const inaviHttpClient = new INaviHttpClient();
