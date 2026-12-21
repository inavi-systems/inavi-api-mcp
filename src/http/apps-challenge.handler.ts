import type { Request, Response } from 'express';

/**
 * Serves the app directory domain verification token as plain text, without auth.
 * Mapped only when a token is configured, so the path answers the usual 404 otherwise.
 */
export function appsChallengeHandler(token: string) {
  return (_request: Request, response: Response): void => {
    response.type('text/plain').send(token);
  };
}
