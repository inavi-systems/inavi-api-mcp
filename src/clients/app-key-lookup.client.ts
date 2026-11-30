import { z } from 'zod';

const REQUEST_TIMEOUT_MS = 5_000;

/** Placeholder in `APP_KEY_LOOKUP_URL` replaced with the app id from the token. */
export const APPLICATION_ID_PLACEHOLDER = '{applicationId}';

const appKeyResponseSchema = z.object({
  data: z.object({ appKey: z.string().min(1) }),
});

export type AppKeyLookupResult =
  | { status: 'found'; appKey: string }
  | { status: 'not-found' }
  /** The app exists but its owner suspended it. Decided by the HTTP status alone. */
  | { status: 'suspended' }
  | { status: 'failed'; reason: string };

export interface AppKeyLookupClientOptions {
  /** Lookup URL with an `{applicationId}` placeholder. */
  urlTemplate: string;
  /** Name of the header that carries `apiKey`. */
  authHeader: string;
  apiKey: string;
  timeoutMs?: number;
}

/** Fetches the INAVI Maps API key of an app from the app key lookup service. */
export class AppKeyLookupClient {
  private readonly timeoutMs: number;

  constructor(private readonly options: AppKeyLookupClientOptions) {
    this.timeoutMs = options.timeoutMs ?? REQUEST_TIMEOUT_MS;
  }

  async findAppKey(appId: string, subject: string): Promise<AppKeyLookupResult> {
    const url = new URL(
      this.options.urlTemplate.replace(APPLICATION_ID_PLACEHOLDER, encodeURIComponent(appId)),
    );
    url.searchParams.set('sub', subject);

    let response: Response;
    try {
      response = await fetch(url, {
        headers: { [this.options.authHeader]: this.options.apiKey, Accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
    } catch (error) {
      // Timeouts and refused connections. The URL is left out of the reason because it has `sub`.
      return { status: 'failed', reason: error instanceof Error ? error.name : 'request failed' };
    }

    if (response.status === 404) {
      return { status: 'not-found' };
    }
    if (response.status === 403) {
      return { status: 'suspended' };
    }
    if (!response.ok) {
      return { status: 'failed', reason: `HTTP ${response.status}` };
    }

    const body = appKeyResponseSchema.safeParse(await response.json().catch(() => undefined));
    if (!body.success) {
      return { status: 'failed', reason: 'unexpected response body' };
    }
    return { status: 'found', appKey: body.data.data.appKey };
  }
}
