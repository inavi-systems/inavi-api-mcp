import { MCP_SCOPE } from '@/http/http.constants';

/**
 * `WWW-Authenticate` value for a 401 raised after the token itself was accepted (the app it
 * selected is gone or suspended). Same shape as the SDK's `requireBearerAuth` challenge, so
 * clients react the same way: start authorization again and let the user pick another app.
 */
export function bearerChallenge(resourceMetadataUrl: string, description: string): string {
  return [
    `Bearer error="invalid_token"`,
    `error_description="${description}"`,
    `scope="${MCP_SCOPE}"`,
    `resource_metadata="${resourceMetadataUrl}"`,
  ].join(', ');
}
