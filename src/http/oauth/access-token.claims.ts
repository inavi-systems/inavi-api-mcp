import { z } from 'zod';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';

/**
 * Claims this server relies on, beyond what `jwtVerify` already checked (signature, `iss`, `aud`,
 * `typ`, `exp`). OAuth claim names are kept as the standard spells them.
 */
export const accessTokenClaimsSchema = z.object({
  sub: z.string().min(1),
  client_id: z.string().min(1),
  scope: z.string(),
  exp: z.number(),
  // Id of the app whose API key serves this token.
  app_id: z.string().min(1),
});

/** What a verified token tells the rest of the request, stored in `AuthInfo.extra`. */
export interface AccessTokenExtra {
  subject: string;
  appId: string;
}

const accessTokenExtraSchema = z.object({ subject: z.string(), appId: z.string() });

/** Reads back the extra values the verifier attached. Throws if the verifier did not run. */
export function accessTokenExtraOf(authInfo: AuthInfo | undefined): AccessTokenExtra {
  return accessTokenExtraSchema.parse(authInfo?.extra);
}
