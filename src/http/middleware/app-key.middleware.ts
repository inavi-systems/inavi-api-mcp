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
  'the app in the INAVI Maps console.';

/** Covers both a deleted and a suspended app; the client authorizes again either way. */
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
      // A tool call answers with a tool error so the model can tell the user why maps stopped;
      // a 401 in the middle of a conversation may reach the user only as a generic connection
      // error. The app's JSON parser has already parsed the body; anything that is not a single
      // tools/call falls through to the 401 below.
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
    }
    if (result.status === 'not-found' || result.status === 'suspended') {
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
