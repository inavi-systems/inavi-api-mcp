import { getOAuthProtectedResourceMetadataUrl } from '@modelcontextprotocol/sdk/server/auth/router.js';
import type { OAuthProtectedResourceMetadata } from '@modelcontextprotocol/sdk/shared/auth.js';
import { MCP_SCOPE } from '@/http/http.constants';

/**
 * RFC 9728 protected resource metadata: tells a client which authorization server issues tokens
 * for this MCP endpoint.
 *
 * Built here rather than with the SDK's `mcpAuthMetadataRouter`, which also serves a copy of the
 * authorization server metadata and needs every endpoint of it. The authorization server is a
 * separate service that publishes its own metadata.
 */
export class ProtectedResourceMetadata {
  /** Absolute URL, advertised in `WWW-Authenticate: Bearer resource_metadata="..."`. */
  readonly url: string;
  /** Path inserted after the well-known prefix, e.g. `/.well-known/oauth-protected-resource/mcp`. */
  readonly path: string;
  readonly document: OAuthProtectedResourceMetadata;

  constructor(resourceUrl: URL, issuer: string) {
    this.url = getOAuthProtectedResourceMetadataUrl(resourceUrl);
    this.path = new URL(this.url).pathname;
    this.document = {
      // Must equal the token audience exactly; clients compare it with the URL they connected to.
      resource: resourceUrl.href,
      authorization_servers: [issuer],
      scopes_supported: [MCP_SCOPE],
      bearer_methods_supported: ['header'],
    };
  }
}
