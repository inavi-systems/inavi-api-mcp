import type { Request, Response } from 'express';

/** Liveness only. Dependencies are not checked, so their outages do not restart this process. */
export function healthHandler(_request: Request, response: Response): void {
  response.json({ status: 'ok' });
}
