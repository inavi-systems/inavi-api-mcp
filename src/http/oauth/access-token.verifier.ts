import { errors as joseErrors, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from 'jose';
import type { OAuthTokenVerifier } from '@modelcontextprotocol/sdk/server/auth/provider.js';
import type { AuthInfo } from '@modelcontextprotocol/sdk/server/auth/types.js';
import { InvalidTokenError, ServerError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import type { AlertService } from '@/http/services/alert.service';
import { accessTokenClaimsSchema, type AccessTokenExtra } from '@/http/oauth/access-token.claims';
import { logger } from '@/utils/logger';

export interface AccessTokenVerifierOptions {
  issuer: string;
  /** The public MCP URL. Tokens for any other resource are rejected. */
  audience: URL;
  /** Signing keys of the authorization server (`createRemoteJWKSet` caches them). */
  keySet: JWTVerifyGetKey;
}

/**
 * jose errors that mean "the key set could not be loaded" rather than "the token is bad".
 * The generic JOSEError is what jose throws when the JWKS endpoint answers with a non-200 status.
 */
const KEY_SET_FAILURE_CODES = new Set([
  joseErrors.JWKSTimeout.code,
  joseErrors.JWKSInvalid.code,
  joseErrors.JOSEError.code,
]);

/**
 * Verifies RFC 9068 access tokens (`typ: at+jwt`, ES256) issued by the authorization server.
 * Plugged into the SDK's `requireBearerAuth`, which turns `InvalidTokenError` into a 401 with the
 * `WWW-Authenticate` challenge.
 *
 * Error descriptions sent to the client stay generic; the actual reason goes to the log. Neither
 * ever contains the token.
 */
export class AccessTokenVerifier implements OAuthTokenVerifier {
  constructor(
    private readonly options: AccessTokenVerifierOptions,
    private readonly alertService: AlertService,
  ) {}

  async verifyAccessToken(token: string): Promise<AuthInfo> {
    const payload = await this.verifySignatureAndClaims(token);

    const claims = accessTokenClaimsSchema.safeParse(payload);
    if (!claims.success) {
      const missing = claims.error.issues.map((issue) => issue.path.join('.')).join(', ');
      logger.log('warning', { message: 'Access token rejected', reason: `bad claims: ${missing}` });
      throw new InvalidTokenError('Invalid access token');
    }

    const extra: AccessTokenExtra = { subject: claims.data.sub, appId: claims.data.app_id };
    return {
      token,
      clientId: claims.data.client_id,
      scopes: claims.data.scope.split(' ').filter((scope) => scope !== ''),
      expiresAt: claims.data.exp,
      resource: this.options.audience,
      extra: { ...extra },
    };
  }

  private async verifySignatureAndClaims(token: string): Promise<JWTPayload> {
    try {
      const { payload } = await jwtVerify(token, this.options.keySet, {
        issuer: this.options.issuer,
        audience: this.options.audience.href,
        algorithms: ['ES256'],
        typ: 'at+jwt',
        requiredClaims: ['exp', 'sub'],
      });
      return payload;
    } catch (error) {
      if (isKeySetFailure(error)) {
        // Without the key set this is a server error, not a token problem.
        void this.alertService.notify(
          'oauth-signing-keys',
          'Could not load the authorization server signing keys',
          error instanceof Error ? error.message : undefined,
        );
        throw new ServerError('Unable to verify access tokens right now');
      }
      logger.log('warning', { message: 'Access token rejected', reason: describe(error) });
      throw new InvalidTokenError('Invalid access token');
    }
  }
}

function isKeySetFailure(error: unknown): boolean {
  // jose reports every token problem as a JOSEError subclass, so anything else is a failure to
  // fetch the key set (connection refused, DNS).
  return !(error instanceof joseErrors.JOSEError) || KEY_SET_FAILURE_CODES.has(error.code);
}

function describe(error: unknown): string {
  if (error instanceof joseErrors.JOSEError) {
    return `${error.code}: ${error.message}`;
  }
  return error instanceof Error ? error.message : String(error);
}
