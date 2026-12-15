import { beforeAll, describe, expect, it, vi } from 'vitest';
import { generateKeyPair, SignJWT } from 'jose';
import { InvalidTokenError, ServerError } from '@modelcontextprotocol/sdk/server/auth/errors.js';
import { AccessTokenVerifier } from '@/http/oauth/access-token.verifier';
import { AlertService } from '@/http/services/alert.service';
import { TEST_ISSUER, TEST_RESOURCE, TEST_SUBJECT, TokenFactory } from './support/token-factory';

describe('AccessTokenVerifier', () => {
  let tokens: TokenFactory;
  let verifier: AccessTokenVerifier;
  const alerts = new AlertService({ environment: 'TEST', webhook: undefined });

  beforeAll(async () => {
    tokens = await TokenFactory.create();
    verifier = new AccessTokenVerifier(
      { issuer: TEST_ISSUER, audience: new URL(TEST_RESOURCE), keySet: tokens.keySet },
      alerts,
    );
  });

  it('accepts a valid token and exposes client, scopes, expiry, subject and app id', async () => {
    const authInfo = await verifier.verifyAccessToken(await tokens.sign());

    expect(authInfo.clientId).toBe('https://client.example.com/metadata.json');
    expect(authInfo.scopes).toEqual(['mcp']);
    expect(authInfo.expiresAt).toBeGreaterThan(Date.now() / 1000);
    expect(authInfo.resource?.href).toBe(TEST_RESOURCE);
    expect(authInfo.extra).toEqual({ subject: TEST_SUBJECT, appId: '353' });
  });

  it.each([
    ['another audience', { claims: { aud: 'https://other.example.com/mcp' } }],
    ['another issuer', { claims: { iss: 'https://evil.example.com/oauth' } }],
    ['a plain JWT type', { typ: 'JWT' }],
    ['an expired token', { expiresIn: Math.floor(Date.now() / 1000) - 60 }],
    ['no app_id', { omit: ['app_id'] }],
    ['a numeric app_id', { claims: { app_id: 353 } }],
    ['no client_id', { omit: ['client_id'] }],
    ['no sub', { omit: ['sub'] }],
  ])('rejects %s as invalid_token', async (_case, options) => {
    const token = await tokens.sign(options);

    await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('rejects a token signed with another algorithm', async () => {
    const secret = new TextEncoder().encode('x'.repeat(32));
    const token = await new SignJWT({
      sub: TEST_SUBJECT,
      app_id: '353',
      client_id: 'c',
      scope: 'mcp',
    })
      .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt', kid: 'test-key' })
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_RESOURCE)
      .setExpirationTime('5m')
      .sign(secret);

    await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('rejects a token signed by an unknown key', async () => {
    const { privateKey } = await generateKeyPair('ES256');
    const token = await new SignJWT({
      sub: TEST_SUBJECT,
      app_id: '353',
      client_id: 'c',
      scope: 'mcp',
    })
      .setProtectedHeader({ alg: 'ES256', typ: 'at+jwt', kid: 'test-key' })
      .setIssuer(TEST_ISSUER)
      .setAudience(TEST_RESOURCE)
      .setExpirationTime('5m')
      .sign(privateKey);

    await expect(verifier.verifyAccessToken(token)).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('rejects garbage as invalid_token', async () => {
    await expect(verifier.verifyAccessToken('not-a-jwt')).rejects.toBeInstanceOf(InvalidTokenError);
  });

  it('reports an unreachable key set as a server error and alerts', async () => {
    const notify = vi.spyOn(alerts, 'notify');
    const unreachable = new AccessTokenVerifier(
      {
        issuer: TEST_ISSUER,
        audience: new URL(TEST_RESOURCE),
        keySet: () => Promise.reject(new TypeError('fetch failed')),
      },
      alerts,
    );

    await expect(unreachable.verifyAccessToken(await tokens.sign())).rejects.toBeInstanceOf(
      ServerError,
    );
    expect(notify).toHaveBeenCalledWith('oauth-signing-keys', expect.any(String), 'fetch failed');
  });
});
