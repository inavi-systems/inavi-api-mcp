import {
  createLocalJWKSet,
  exportJWK,
  generateKeyPair,
  SignJWT,
  type CryptoKey,
  type JWTPayload,
  type JWTVerifyGetKey,
} from 'jose';

export const TEST_ISSUER = 'https://auth.example.com/oauth';
export const TEST_RESOURCE = 'https://mcp.example.com/mcp';
export const TEST_SUBJECT = 'a'.repeat(64);
const KEY_ID = 'test-key';

export interface TokenOptions {
  claims?: JWTPayload;
  /** Claims to drop from the defaults. */
  omit?: string[];
  typ?: string;
  expiresIn?: string | number;
}

/**
 * Signs access tokens the way the authorization server does (RFC 9068, ES256), with a key pair
 * made for the test run. `keySet` is what the verifier gets instead of the remote JWKS.
 */
export class TokenFactory {
  private constructor(
    private readonly privateKey: CryptoKey,
    readonly keySet: JWTVerifyGetKey,
  ) {}

  static async create(): Promise<TokenFactory> {
    const { privateKey, publicKey } = await generateKeyPair('ES256');
    const publicJwk = { ...(await exportJWK(publicKey)), kid: KEY_ID, alg: 'ES256' };
    return new TokenFactory(privateKey, createLocalJWKSet({ keys: [publicJwk] }));
  }

  async sign(options: TokenOptions = {}): Promise<string> {
    const defaults: JWTPayload = {
      iss: TEST_ISSUER,
      aud: TEST_RESOURCE,
      sub: TEST_SUBJECT,
      client_id: 'https://client.example.com/metadata.json',
      scope: 'mcp',
      app_id: '353',
    };
    const payload = Object.fromEntries(
      Object.entries({ ...defaults, ...options.claims }).filter(
        ([name]) => !(options.omit ?? []).includes(name),
      ),
    );
    return new SignJWT(payload)
      .setProtectedHeader({ alg: 'ES256', typ: options.typ ?? 'at+jwt', kid: KEY_ID })
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? '5m')
      .sign(this.privateKey);
  }
}
