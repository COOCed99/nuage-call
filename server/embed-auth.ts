/**
 * Bearer-token auth for Nuage Call pages embedded inside HubSpot (calling widget,
 * iframe modals opened from the CRM card).
 *
 * Why not the session cookie? Inside app.hubspot.com our page is a
 * third-party iframe: SameSite=Lax cookies are never sent, Safari blocks
 * third-party cookies outright, and Chrome partitions them. So the iframe
 * opens a top-level popup for "Sign in with HubSpot", the popup posts a
 * short-lived signed token back to the iframe (same origin only), and the
 * iframe sends it as `Authorization: Bearer ...` on every /api call.
 *
 * Bearer headers are never attached automatically by the browser, so this
 * does not reopen CSRF the way SameSite=None cookies would.
 */
import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { authService } from './auth-service';

const TOKEN_PREFIX = 'nuage1';
const DEFAULT_TTL_SECONDS = 8 * 60 * 60; // one working day

function signingKey(): string {
  const secret = process.env.EMBED_TOKEN_SECRET || process.env.SESSION_SECRET;
  if (!secret) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('EMBED_TOKEN_SECRET or SESSION_SECRET must be set in production');
    }
    return 'dev-embed-secret';
  }
  return secret;
}

function b64url(input: Buffer | string) {
  return Buffer.from(input).toString('base64url');
}

function hmac(payload: string) {
  return crypto.createHmac('sha256', signingKey()).update(payload).digest('base64url');
}

export function signEmbedToken(authUserId: string, ttlSeconds = DEFAULT_TTL_SECONDS): string {
  const body = b64url(JSON.stringify({ u: authUserId, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  const payload = `${TOKEN_PREFIX}.${body}`;
  return `${payload}.${hmac(payload)}`;
}

export function verifyEmbedToken(token: string): { authUserId: string } | null {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== TOKEN_PREFIX) return null;
  const payload = `${parts[0]}.${parts[1]}`;
  const expected = Buffer.from(hmac(payload));
  const actual = Buffer.from(parts[2]);
  if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
  try {
    const data = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    if (typeof data.u !== 'string' || typeof data.exp !== 'number') return null;
    if (data.exp < Math.floor(Date.now() / 1000)) return null;
    return { authUserId: data.u };
  } catch {
    return null;
  }
}

/**
 * Runs after passport.session(). If there is no cookie session but a valid
 * embed bearer token is present, populate req.user so requireAuth/requireRole
 * and req.isAuthenticated() behave exactly as for a cookie session.
 */
export async function embedBearerAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    if (req.user) return next();
    const header = req.headers.authorization;
    if (!header || !header.startsWith(`Bearer ${TOKEN_PREFIX}.`)) return next();
    const verified = verifyEmbedToken(header.slice('Bearer '.length));
    if (!verified) return next();
    const user = await authService.getUserById(verified.authUserId);
    if (user) {
      (req as any).user = user;
      (req as any).authViaEmbedToken = true;
    }
    next();
  } catch (error) {
    next(error);
  }
}
