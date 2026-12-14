import crypto from 'crypto';
import { describe, expect, it, vi, beforeAll } from 'vitest';

// The modules import db/storage transitively; stub them so no DATABASE_URL is needed.
vi.mock('../server/auth-service', () => ({ authService: { getUserById: vi.fn() } }));
vi.mock('../server/db', () => ({ db: {} }));
vi.mock('../server/storage', () => ({ storage: {} }));
vi.mock('../server/rbac', () => ({ requireRole: () => (_req: any, _res: any, next: any) => next() }));

beforeAll(() => {
  process.env.SESSION_SECRET = 'test-secret';
  process.env.HUBSPOT_CLIENT_SECRET = 'hs-client-secret';
  process.env.BASE_URL = 'https://nuage.example.com';
});

describe('embed bearer tokens', () => {
  it('round-trips a valid token', async () => {
    const { signEmbedToken, verifyEmbedToken } = await import('../server/embed-auth');
    expect(verifyEmbedToken(signEmbedToken('user-1'))).toEqual({ authUserId: 'user-1' });
  });

  it('rejects tampered and expired tokens', async () => {
    const { signEmbedToken, verifyEmbedToken } = await import('../server/embed-auth');
    const [prefix, , sig] = signEmbedToken('user-1').split('.');
    const forgedBody = Buffer.from(JSON.stringify({ u: 'admin', exp: 9999999999 })).toString('base64url');
    expect(verifyEmbedToken(`${prefix}.${forgedBody}.${sig}`)).toBeNull();
    expect(verifyEmbedToken(signEmbedToken('user-1', -10))).toBeNull();
    expect(verifyEmbedToken('garbage')).toBeNull();
  });
});

describe('HubSpot signature v3', () => {
  function run(headers: Record<string, string>, url: string, method = 'GET', body = '') {
    return import('../server/hubspot-extension-routes').then(({ verifyHubSpotSignatureV3 }) => {
      const req: any = {
        method,
        originalUrl: url,
        rawBody: body ? Buffer.from(body) : undefined,
        header: (name: string) => headers[name.toLowerCase()],
        get: (name: string) => headers[name.toLowerCase()],
      };
      let status = 200;
      const res: any = { status: (s: number) => ((status = s), res), json: () => res };
      let passed = false;
      verifyHubSpotSignatureV3(req, res, () => (passed = true));
      return { passed, status };
    });
  }

  function sign(method: string, url: string, body: string, ts: number) {
    const source = `${method}https://nuage.example.com${url}${body}${ts}`;
    return crypto.createHmac('sha256', 'hs-client-secret').update(source).digest('base64');
  }

  it('accepts a correctly signed request', async () => {
    const url = '/api/hubspot/ext/contact-activity?phone=555&portalId=123&userEmail=a@b.com';
    const ts = Date.now();
    const result = await run(
      { 'x-hubspot-signature-v3': sign('GET', url, '', ts), 'x-hubspot-request-timestamp': String(ts) },
      url,
    );
    expect(result.passed).toBe(true);
  });

  it('rejects a different portal than the one signed', async () => {
    const ts = Date.now();
    const signedUrl = '/api/hubspot/ext/contact-activity?portalId=123';
    const result = await run(
      { 'x-hubspot-signature-v3': sign('GET', signedUrl, '', ts), 'x-hubspot-request-timestamp': String(ts) },
      '/api/hubspot/ext/contact-activity?portalId=999',
    );
    expect(result).toEqual({ passed: false, status: 401 });
  });

  it('rejects stale timestamps', async () => {
    const url = '/api/hubspot/ext/contact-activity?portalId=123';
    const ts = Date.now() - 10 * 60 * 1000;
    const result = await run(
      { 'x-hubspot-signature-v3': sign('GET', url, '', ts), 'x-hubspot-request-timestamp': String(ts) },
      url,
    );
    expect(result.passed).toBe(false);
  });
});
