import type { WebhookAlertClient } from '@/clients/webhook-alert.client';
import { logger } from '@/utils/logger';

const SERVICE_NAME = 'INAVI Maps API MCP';

/** Alerts of the same kind within this window are folded into the first one. */
const THROTTLE_WINDOW_MS = 5 * 60 * 1000;

export type AlertKind = 'oauth-signing-keys' | 'app-key-lookup' | 'unhandled-error';

export interface AlertServiceOptions {
  /** Prefix that tells environments apart, e.g. `DEV`. */
  environment: string;
  /** Without a webhook, alerts are logged only. */
  webhook: WebhookAlertClient | undefined;
  now?: () => number;
}

/**
 * Reports server-side failures that need an operator: an unreachable dependency or an unhandled
 * error. Client errors such as invalid tokens are not reported.
 *
 * Messages must not contain credentials or personal data. Callers pass a summary and a short
 * detail such as an HTTP status.
 */
export class AlertService {
  private readonly lastSentAt = new Map<AlertKind, number>();
  private readonly now: () => number;

  constructor(private readonly options: AlertServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  /** Logs the failure, then posts it unless the same kind was posted within the window. */
  async notify(kind: AlertKind, summary: string, detail?: string): Promise<void> {
    logger.log('error', { message: summary, alert: kind, detail });

    if (!this.options.webhook || this.isThrottled(kind)) {
      return;
    }
    this.lastSentAt.set(kind, this.now());

    const suffix = detail ? ` (${detail})` : '';
    const text = `[${this.options.environment}] ${SERVICE_NAME} ${summary}${suffix}`;
    try {
      await this.options.webhook.post(text);
    } catch (error) {
      logger.log('error', { message: 'Failed to post an alert', alert: kind, error });
    }
  }

  private isThrottled(kind: AlertKind): boolean {
    const lastSentAt = this.lastSentAt.get(kind);
    return lastSentAt !== undefined && this.now() - lastSentAt < THROTTLE_WINDOW_MS;
  }
}
