import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { loadHttpConfig } from '@/config/env.config';
import { createHttpApp } from '@/http/app';

const PATH = '/.well-known/openai-apps-challenge';
const REQUIRED = {
  MCP_PUBLIC_URL: 'https://mcp.example.com/mcp',
  OAUTH_ISSUER: 'https://auth.example.com/oauth',
  APP_KEY_LOOKUP_URL: 'https://lookup.example.com/apps/{applicationId}/key',
  APP_KEY_LOOKUP_AUTH_HEADER: 'X-Test-Auth',
  APP_KEY_LOOKUP_API_KEY: 'test-lookup-key',
};

function appWith(challenge?: string) {
  const source =
    challenge === undefined ? REQUIRED : { ...REQUIRED, OPENAI_APPS_CHALLENGE: challenge };
  return createHttpApp(loadHttpConfig(source));
}

describe('apps challenge endpoint', () => {
  it('serves the configured token as plain text without a bearer token', async () => {
    const response = await request(appWith('test-challenge-token')).get(PATH);

    expect(response.status).toBe(200);
    expect(response.headers['content-type']).toMatch(/^text\/plain/);
    expect(response.text).toBe('test-challenge-token');
  });

  it.each([undefined, '', '  '])('answers 404 when the token is %j', async (challenge) => {
    const response = await request(appWith(challenge)).get(PATH);

    expect(response.status).toBe(404);
  });
});
