import type { NextFunction, Request, Response } from 'express';
import type { AlertService } from '@/http/services/alert.service';

/** Express default 404 is an HTML page; MCP clients expect JSON. */
export function notFoundHandler(_request: Request, response: Response): void {
  response.status(404).json({ error: 'not_found' });
}

/** Errors Express raised itself (e.g. a malformed JSON body) carry a 4xx status. */
function clientErrorStatusOf(error: unknown): number | undefined {
  const status = (error as { status?: unknown } | null)?.status;
  return typeof status === 'number' && status >= 400 && status < 500 ? status : undefined;
}

/**
 * Last stop for errors thrown by handlers. Client errors are answered as they are; anything else
 * is a 500 and an alert. The response never echoes the error message.
 */
export class ErrorMiddleware {
  constructor(private readonly alertService: AlertService) {}

  readonly handle = (
    error: unknown,
    _request: Request,
    response: Response,
    next: NextFunction,
  ): void => {
    const clientStatus = clientErrorStatusOf(error);
    if (clientStatus !== undefined) {
      response.status(clientStatus).json({ error: 'invalid_request' });
      return;
    }

    void this.alertService.notify(
      'unhandled-error',
      'Unhandled server error',
      error instanceof Error ? error.message : String(error),
    );
    if (response.headersSent) {
      // Express closes the connection when a started response hits the default handler.
      next(error);
      return;
    }
    response.status(500).json({
      jsonrpc: '2.0',
      error: { code: -32603, message: 'Internal server error' },
      id: null,
    });
  };
}
