import type { NextFunction, Request, Response } from 'express';
import type { AppKeyContext } from '@/context/app-key.context';
import { accessTokenExtraOf } from '@/http/oauth/access-token.claims';
import { bearerChallenge } from '@/http/oauth/bearer-challenge';
import type { AppKeyService } from '@/http/services/app-key.service';

/**
 * Runs after the bearer token middleware. Resolves the API key of the app named in the token and
 * runs the rest of the request inside `appKeyContext`, so tools read that key.
 *
 * A separate step from token verification because a lookup failure answers 503, which the SDK's
 * `requireBearerAuth` cannot return.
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
    if (result.status === 'not-found') {
      // invalid_token makes the client authorize again and pick another app.
      const description = 'The selected app is no longer available';
      response
        .status(401)
        .set('WWW-Authenticate', bearerChallenge(this.resourceMetadataUrl, description))
        .json({ error: 'invalid_token', error_description: description });
      return;
    }
    response.status(503).json({
      error: 'temporarily_unavailable',
      error_description: 'The service is temporarily unavailable',
    });
  };
}
