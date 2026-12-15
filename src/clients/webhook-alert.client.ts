const REQUEST_TIMEOUT_MS = 5_000;

/** Posts plain-text alerts to an incoming webhook that accepts `{ "text": "..." }`. */
export class WebhookAlertClient {
  constructor(
    private readonly webhookUrl: string,
    private readonly timeoutMs: number = REQUEST_TIMEOUT_MS,
  ) {}

  async post(text: string): Promise<void> {
    const response = await fetch(this.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!response.ok) {
      // The webhook URL is a credential, so the error carries the status only.
      throw new Error(`Alert webhook responded with HTTP ${response.status}`);
    }
  }
}
