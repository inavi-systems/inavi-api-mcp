import dotenv from 'dotenv';
import { z } from 'zod';
import { fromProjectRoot } from '@/utils/paths';

// stdout is reserved for JSON-RPC. If dotenv prints anything, the host's message parsing breaks,
// so stdout writes are sealed while it loads.
const originalWrite = process.stdout.write.bind(process.stdout);
process.stdout.write = (() => true) as typeof process.stdout.write;
dotenv.config({ path: fromProjectRoot('.env'), quiet: true });
process.stdout.write = originalWrite;

/**
 * Settings shared by both transports. Every value has a default, so importing this module never
 * fails; the transport-specific settings are validated by the entry point that needs them
 * (`loadStdioConfig` / `loadHttpConfig`).
 */
const envSchema = z.object({
  /**
   * **For testing against another endpoint only. Not documented in user docs (README,
   * .env.example).** Apart from the app key, there is nothing for users to change.
   */
  INAVI_DOMAIN: z.string().url('INAVI_DOMAIN must be a URL.').default('https://imaps.inavi.com'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
});

type EnvSource = Record<string, string | undefined>;

/**
 * Validates `source` against `schema`, or reports every problem on stderr and throws.
 * Errors go to stderr because stdout belongs to JSON-RPC in stdio mode.
 */
function parseEnv<Schema extends z.ZodTypeAny>(
  schema: Schema,
  source: EnvSource,
  label: string,
): z.infer<Schema> {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n');
    process.stderr.write(`[env] Invalid ${label} environment variables:\n${detail}\n`);
    throw new Error(`Failed to load ${label} environment variables.`);
  }
  return parsed.data;
}

const env = parseEnv(envSchema, process.env, 'common');

/**
 * **Not exposed as environment variables.** The CDN goes straight into the map template's
 * connection allowlist (CSP), so changing it would leave the map blank or allow the wrong origin.
 * The timeout is not a user choice either. If either needs to change, fix it here and release a
 * new version.
 */
const CDN_DOMAIN = 'https://timbase.inavi.com';
const REQUEST_TIMEOUT_MS = 10_000;

export const config = {
  env: env.NODE_ENV,
  isTest: env.NODE_ENV === 'test',
  inavi: {
    domain: env.INAVI_DOMAIN,
    /** API base URL without the API key segment; the key is added per request. */
    baseUrl: `${env.INAVI_DOMAIN}/maps/v3.0`,
    /**
     * Host serving the Web SDK's actual resources (JS, CSS, vector tiles, sprites, glyphs).
     * The API domain serves only the bootstrap loader, which then fetches the SDK from this host.
     * It must be in the view's CSP; without it the map renders blank.
     */
    cdnDomain: CDN_DOMAIN,
    timeoutMs: REQUEST_TIMEOUT_MS,
  },
} as const;

export type Config = typeof config;

const stdioEnvSchema = z.object({
  INAVI_APPKEY: z
    .string()
    .min(1, 'INAVI_APPKEY is required. Set it in a .env file or as an environment variable.'),
});

export interface StdioConfig {
  /** The single API key a local (stdio) install uses for every call. */
  appKey: string;
}

/** Settings for the stdio transport: one user, one API key from the environment. */
export function loadStdioConfig(source: EnvSource = process.env): StdioConfig {
  return { appKey: parseEnv(stdioEnvSchema, source, 'stdio').INAVI_APPKEY };
}

const optionalString = z
  .string()
  .optional()
  .transform((value) => (value === undefined || value.trim() === '' ? undefined : value.trim()));

const httpEnvSchema = z.object({
  MCP_PUBLIC_URL: z.string().url('MCP_PUBLIC_URL must be a URL (the public MCP endpoint).'),
  MCP_PORT: z.coerce.number().int().min(1).max(65535).default(3100),
  // Loopback unless the server is meant to be reached directly; set 0.0.0.0 for that.
  MCP_HOST: optionalString.transform((value) => value ?? '127.0.0.1'),
  OAUTH_ISSUER: z.string().url('OAUTH_ISSUER must be a URL.'),
  OAUTH_JWKS_URL: optionalString.pipe(z.string().url('OAUTH_JWKS_URL must be a URL.').optional()),
  APP_KEY_LOOKUP_URL: z
    .string()
    .url('APP_KEY_LOOKUP_URL must be a URL template.')
    .refine(
      (value) => value.includes('{applicationId}'),
      'APP_KEY_LOOKUP_URL must contain {applicationId}.',
    ),
  APP_KEY_LOOKUP_AUTH_HEADER: z.string().min(1, 'APP_KEY_LOOKUP_AUTH_HEADER is required.'),
  APP_KEY_LOOKUP_API_KEY: z.string().min(1, 'APP_KEY_LOOKUP_API_KEY is required.'),
  APP_KEY_CACHE_SECONDS: z.coerce.number().int().min(0).default(60),
  APP_KEY_CACHE_MAX_ENTRIES: z.coerce.number().int().min(1).default(10_000),
  ALERT_WEBHOOK_URL: optionalString.pipe(
    z.string().url('ALERT_WEBHOOK_URL must be a URL.').optional(),
  ),
  ALERT_ENVIRONMENT: optionalString.transform((value) => value ?? 'LOCAL'),
  OPENAI_APPS_CHALLENGE: optionalString,
});

export interface HttpConfig {
  server: {
    port: number;
    /** Listen address. */
    host: string;
  };
  /** Public MCP endpoint. It is the resource identifier and the token `aud`. */
  resourceUrl: URL;
  oauth: {
    issuer: string;
    jwksUrl: URL;
  };
  appKeyLookup: {
    /** Lookup URL with an `{applicationId}` placeholder. */
    urlTemplate: string;
    /** Header that carries `apiKey`. */
    authHeader: string;
    apiKey: string;
    cacheSeconds: number;
    cacheMaxEntries: number;
  };
  alert: {
    webhookUrl: string | undefined;
    environment: string;
  };
  /** Token served for app directory domain verification; unset serves nothing. */
  appsChallenge: string | undefined;
}

/** Settings for the remote (Streamable HTTP + OAuth) transport. */
export function loadHttpConfig(source: EnvSource = process.env): HttpConfig {
  const httpEnv = parseEnv(httpEnvSchema, source, 'HTTP');
  // The issuer is compared byte for byte with the token `iss`, so it is used as given.
  const issuer = httpEnv.OAUTH_ISSUER;
  return {
    server: { port: httpEnv.MCP_PORT, host: httpEnv.MCP_HOST },
    resourceUrl: new URL(httpEnv.MCP_PUBLIC_URL),
    oauth: {
      issuer,
      jwksUrl: new URL(httpEnv.OAUTH_JWKS_URL ?? `${issuer.replace(/\/$/, '')}/jwks`),
    },
    appKeyLookup: {
      urlTemplate: httpEnv.APP_KEY_LOOKUP_URL,
      authHeader: httpEnv.APP_KEY_LOOKUP_AUTH_HEADER,
      apiKey: httpEnv.APP_KEY_LOOKUP_API_KEY,
      cacheSeconds: httpEnv.APP_KEY_CACHE_SECONDS,
      cacheMaxEntries: httpEnv.APP_KEY_CACHE_MAX_ENTRIES,
    },
    alert: { webhookUrl: httpEnv.ALERT_WEBHOOK_URL, environment: httpEnv.ALERT_ENVIRONMENT },
    appsChallenge: httpEnv.OPENAI_APPS_CHALLENGE,
  };
}
