import type { RequestHandler } from 'express';
import { requireBearerAuth } from '@modelcontextprotocol/sdk/server/auth/middleware/bearerAuth.js';
import { MCP_SCOPE } from '@/http/http.constants';
import type { AccessTokenVerifier } from '@/http/oauth/access-token.verifier';
import type { ProtectedResourceMetadata } from '@/http/oauth/protected-resource-metadata';

/**
 * The SDK middleware does the protocol work: extracts the bearer token, answers 401 with
 * `WWW-Authenticate: Bearer ... resource_metadata="..."`, checks the `mcp` scope and puts the
 * verified token on `request.auth`. This server only supplies the verifier.
 */
export function bearerAuthMiddleware(
  verifier: AccessTokenVerifier,
  metadata: ProtectedResourceMetadata,
): RequestHandler {
  return requireBearerAuth({
    verifier,
    requiredScopes: [MCP_SCOPE],
    resourceMetadataUrl: metadata.url,
  });
}
