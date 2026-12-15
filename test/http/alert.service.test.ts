import { describe, expect, it, vi } from 'vitest';
import type { WebhookAlertClient } from '@/clients/webhook-alert.client';
import { AlertService } from '@/http/services/alert.service';

function serviceWithWebhook() {
  let now = 0;
  const post = vi.fn((_text: string) => Promise.resolve());
  const service = new AlertService({
    environment: 'DEV',
    webhook: { post } as unknown as WebhookAlertClient,
    now: () => now,
  });
  return {
    service,
    post,
    advance: (milliseconds: number) => {
      now += milliseconds;
    },
  };
}

describe('AlertService', () => {
  it('prefixes the environment and appends the detail', async () => {
    const { service, post } = serviceWithWebhook();

    await service.notify('app-key-lookup', 'App key lookup failed', 'HTTP 503');

    expect(post).toHaveBeenCalledWith('[DEV] INAVI Maps API MCP App key lookup failed (HTTP 503)');
  });

  it('folds alerts of the same kind within five minutes', async () => {
    const { service, post, advance } = serviceWithWebhook();

    await service.notify('app-key-lookup', 'first');
    advance(4 * 60 * 1000);
    await service.notify('app-key-lookup', 'second');
    advance(61 * 1000);
    await service.notify('app-key-lookup', 'third');

    expect(post.mock.calls.map(([text]) => text)).toEqual([
      '[DEV] INAVI Maps API MCP first',
      '[DEV] INAVI Maps API MCP third',
    ]);
  });

  it('throttles each kind separately', async () => {
    const { service, post } = serviceWithWebhook();

    await service.notify('app-key-lookup', 'lookup down');
    await service.notify('oauth-signing-keys', 'keys down');

    expect(post).toHaveBeenCalledTimes(2);
  });

  it('only logs when no webhook is configured', async () => {
    const service = new AlertService({ environment: 'LOCAL', webhook: undefined });

    await expect(service.notify('unhandled-error', 'boom')).resolves.toBeUndefined();
  });

  it('survives a failing webhook', async () => {
    const service = new AlertService({
      environment: 'DEV',
      webhook: { post: () => Promise.reject(new Error('down')) } as unknown as WebhookAlertClient,
    });

    await expect(service.notify('unhandled-error', 'boom')).resolves.toBeUndefined();
  });
});
