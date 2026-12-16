import type { NextFunction, Request, Response } from 'express';
import type { AppKeyContext } from '@/context/app-key.context';
import { accessTokenExtraOf } from '@/http/oauth/access-token.claims';
import { bearerChallenge } from '@/http/oauth/bearer-challenge';
import type { AppKeyService } from '@/http/services/app-key.service';

/** Tool result text for a suspended app. The model relays it to the user. */
export const SUSPENDED_APP_MESSAGE =
  "The app selected for this connection has been suspended at its owner's request, so INAVI Maps " +
  'tools cannot run. Retrying will not help. Tell the user that to keep using map features they ' +
  'need to reconnect (re-authorize) the INAVI Maps connector and choose another app, or resume ' +
  'the app on INAVI Maps (https://mapsapi.inavisys.com/).';

/** For an app that no longer exists; the client authorizes again and the user picks another. */
const UNAVAILABLE_APP_DESCRIPTION = 'The selected app is no longer available';

/**
 * The id of a single JSON-RPC `tools/call` request, or `undefined` for anything else (other
 * methods, notifications, batches, a body that is not JSON-RPC or was not parsed).
 */
function toolCallIdOf(body: unknown): string | number | undefined {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return undefined;
  }
  const { jsonrpc, method, id } = body as Record<string, unknown>;
  if (jsonrpc !== '2.0' || method !== 'tools/call') {
    return undefined;
  }
  return typeof id === 'string' || typeof id === 'number' ? id : undefined;
}

/**
 * Runs after the bearer token middleware. Resolves the API key of the app named in the token and
 * runs the rest of the request inside `appKeyContext`, so tools read that key.
 *
 * A separate step from token verification because a lookup failure answers 503 and a suspended
 * app answers a tool error, which the SDK's `requireBearerAuth` cannot return.
 *
 * A suspended app keeps its connection: requests other than tool calls (initialize, tools/list,
 * resources) need no key and go on as usual, and only tool calls fail with
 * `SUSPENDED_APP_MESSAGE`. A 401 would not reach the user: clients send initialize and
 * tools/list before every tool call, so they would stop there and show only a generic sign-in
 * error.
 */
export class AppKeyMiddleware {
  constructor(
    private readonly appKeyService: AppKeyService,
    private readonly appKeyContext: AppKeyContext,
    private readonly resourceMetadataUrl: string,
  ) {}

  readonly handle = async (
    request: Request,
    response: Response,
    next: NextFunction,
  ): Promise<void> => {
    const { appId, subject } = accessTokenExtraOf(request.auth);
    const result = await this.appKeyService.resolve(appId, subject);

    if (result.status === 'found') {
      // Express calls the next handler synchronously inside next(), so the handler and everything
      // it awaits run within this scope.
      this.appKeyContext.run(result.appKey, next);
      return;
    }
    if (result.status === 'suspended') {
      // The app's JSON parser has already parsed the body. A single tools/call is answered here
      // without reaching the MCP server.
      const id = toolCallIdOf(request.body);
      if (id !== undefined) {
        // JSON, like the stateless transport (enableJsonResponse) answers every request.
        response.status(200).json({
          jsonrpc: '2.0',
          id,
          result: { content: [{ type: 'text', text: SUSPENDED_APP_MESSAGE }], isError: true },
        });
        return;
      }
      // Everything else, including batches and bodies that are not JSON-RPC, goes on with no key
      // bound: the transport answers malformed bodies itself, and a tool call inside a batch
      // fails with the same message when it reads the key.
      this.appKeyContext.runWithoutKey(SUSPENDED_APP_MESSAGE, next);
      return;
    }
    if (result.status === 'not-found') {
      // invalid_token makes the client authorize again and pick another app.
      response
        .status(401)
        .set(
          'WWW-Authenticate',
          bearerChallenge(this.resourceMetadataUrl, UNAVAILABLE_APP_DESCRIPTION),
        )
        .json({ error: 'invalid_token', error_description: UNAVAILABLE_APP_DESCRIPTION });
      return;
    }
    response.status(503).json({
      error: 'temporarily_unavailable',
      error_description: 'The service is temporarily unavailable',
    });
  };
}
