/**
 * "Sign in with HubSpot" + marketplace install, in one OAuth flow.
 *
 *   GET /api/auth/hubspot            -> redirect to HubSpot authorize
 *        ?redirect=/path              internal path to land on afterwards
 *        ?embed=1                     opened as a popup from an embedded page;
 *                                     finishes by posting a bearer token back
 *   GET /api/auth/hubspot/callback   -> exchange code, identify user + portal,
 *                                     provision org/portal/membership, log in
 *   GET /api/auth/providers          -> which login methods are enabled
 *
 * The first person from a HubSpot account to authorize installs the app:
 * a Nuage Call organization and portal are created and they become its admin.
 * Later users from the same HubSpot account join that organization.
 */
import { Router, type Request, type Response } from 'express';
import crypto from 'crypto';
import { and, count, eq } from 'drizzle-orm';
import { db } from './db';
import {
  organizations,
  organizationMemberships,
  portals,
  portalUsers,
  orgBilling,
} from '@shared/schema';
import { authService } from './auth-service';
import { hubspotAuthService, type HubSpotTokenInfo, type TokenResponse } from './hubspot-auth-service';
import { hubspotAppConfig } from './hubspot-app-config';
import { signEmbedToken } from './embed-auth';
import { storage } from './storage';
import { sendLead } from './lead-service';
import { provisionNewOrg } from './twilio-subaccounts';

export const hubspotOAuthRouter = Router();

const STATE_TTL_MS = 10 * 60 * 1000;

interface PendingHubSpotOAuth {
  state: string;
  redirect: string;
  embed: boolean;
  /** sha256 of a secret the embedded page holds; it collects the token with it. */
  handoff?: string;
  createdAt: number;
}

/**
 * Sign-in results waiting for an embedded page to collect them. HubSpot's
 * login pages cut the popup's link back to its opener (Cross-Origin-Opener-
 * Policy), so postMessage can't be relied on; the embedded page polls instead.
 */
const embedHandoffs = new Map<string, { message: Record<string, unknown>; at: number }>();

function hashHandoff(secret: string) {
  return crypto.createHash('sha256').update(secret).digest('hex');
}

function pruneHandoffs() {
  const now = Date.now();
  embedHandoffs.forEach((v, k) => {
    if (now - v.at > STATE_TTL_MS) embedHandoffs.delete(k);
  });
}

hubspotOAuthRouter.get('/hubspot/embed-result', (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const secret = req.query.handoff;
  if (typeof secret !== 'string' || !/^[a-f0-9]{64}$/.test(secret)) {
    return res.status(400).json({ status: 'invalid' });
  }
  pruneHandoffs();
  const key = hashHandoff(secret);
  const entry = embedHandoffs.get(key);
  if (!entry) return res.json({ status: 'pending' });
  embedHandoffs.delete(key);
  res.json({ status: 'done', result: entry.message });
});

function safeRedirect(value: unknown): string {
  if (typeof value === 'string' && value.startsWith('/') && !value.startsWith('//')) {
    return value;
  }
  return '/';
}

export function passwordLoginEnabled() {
  return process.env.AUTH_PASSWORD_LOGIN_ENABLED === 'true';
}

hubspotOAuthRouter.get('/providers', (_req, res) => {
  res.json({
    hubspot: hubspotAppConfig.isConfigured,
    google: !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    microsoft: !!(process.env.MICROSOFT_CLIENT_ID && process.env.MICROSOFT_CLIENT_SECRET),
    password: passwordLoginEnabled(),
  });
});

hubspotOAuthRouter.get('/hubspot', (req: Request, res: Response) => {
  if (!hubspotAppConfig.isConfigured) {
    return res.status(503).send('HubSpot sign-in is not configured (HUBSPOT_CLIENT_ID / HUBSPOT_CLIENT_SECRET).');
  }

  const pending: PendingHubSpotOAuth = {
    state: crypto.randomBytes(32).toString('hex'),
    redirect: safeRedirect(req.query.redirect),
    embed: req.query.embed === '1',
    handoff:
      typeof req.query.handoff === 'string' && /^[a-f0-9]{64}$/.test(req.query.handoff)
        ? hashHandoff(req.query.handoff)
        : undefined,
    createdAt: Date.now(),
  };
  (req.session as any).hubspotOAuth = pending;

  req.session.save((err) => {
    if (err) {
      console.error('[HubSpot OAuth] Failed to persist state:', err);
      return res.status(500).send('Could not start HubSpot sign-in');
    }
    res.redirect(hubspotAuthService.getAppAuthorizationUrl(pending.state));
  });
});

hubspotOAuthRouter.get('/hubspot/callback', async (req: Request, res: Response) => {
  const pending = (req.session as any).hubspotOAuth as PendingHubSpotOAuth | undefined;
  delete (req.session as any).hubspotOAuth;

  const { code, state, error } = req.query;

  if (error) {
    return finish(res, pending, { error: String(req.query.error_description || error) });
  }
  if (!pending || typeof state !== 'string' || !timingSafeEqualStr(state, pending.state)) {
    // Installs started from the HubSpot marketplace land here without a
    // state we issued. Restart the flow from our side so we get one.
    if (typeof code === 'string' && !pending) {
      return res.redirect('/api/auth/hubspot');
    }
    return res.status(400).send('Invalid or expired sign-in state. Please try again.');
  }
  if (Date.now() - pending.createdAt > STATE_TTL_MS) {
    return res.status(400).send('Sign-in took too long. Please try again.');
  }
  if (typeof code !== 'string') {
    return res.status(400).send('Missing authorization code');
  }

  try {
    const tokens = await hubspotAuthService.exchangeAppCode(code);
    const info = await hubspotAuthService.getTokenInfo(tokens.access_token);
    const owner = await lookupOwner(tokens.access_token, info.user);

    const user = await authService.authenticateOAuth({
      provider: 'hubspot',
      providerUserId: String(info.user_id),
      email: info.user,
      firstName: owner?.firstName || undefined,
      lastName: owner?.lastName || undefined,
    });

    const result = await provisionHubSpotAccount(user.id, info, tokens, owner);
    await storage.setUserActiveOrg(user.id, result.organizationId);
    if (result.isNew) {
      provisionNewOrg(result.organizationId);
      sendLead({
        email: info.user,
        firstName: owner?.firstName,
        lastName: owner?.lastName,
        company: info.hub_domain,
        website: info.hub_domain,
        source: 'HubSpot install',
        details: `HubSpot account ${info.hub_id}`,
      });
    }

    req.login(user, (err) => {
      if (err) {
        console.error('[HubSpot OAuth] Session login failed:', err);
        return res.status(500).send('Session error');
      }
      finish(res, pending, {
        authUserId: user.id,
        pendingApproval: !result.active,
      });
    });
  } catch (err: any) {
    console.error('[HubSpot OAuth] Callback failed:', err);
    finish(res, pending, { error: err?.message || 'HubSpot sign-in failed' });
  }
});

function timingSafeEqualStr(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && crypto.timingSafeEqual(ab, bb);
}

function finish(
  res: Response,
  pending: PendingHubSpotOAuth | undefined,
  outcome: { authUserId?: string; pendingApproval?: boolean; error?: string },
) {
  if (pending?.embed) {
    // Popup opened by an embedded page: hand a bearer token to the opener.
    const message = outcome.error
      ? { type: 'nuage:hubspot-auth', ok: false, error: outcome.error }
      : {
          type: 'nuage:hubspot-auth',
          ok: true,
          token: signEmbedToken(outcome.authUserId!),
          pendingApproval: !!outcome.pendingApproval,
        };
    if (pending.handoff) {
      pruneHandoffs();
      embedHandoffs.set(pending.handoff, { message, at: Date.now() });
    }
    const json = JSON.stringify(message).replace(/</g, '\\u003c');
    res.setHeader('Cache-Control', 'no-store');
    return res.type('html').send(`<!doctype html><html><body style="font-family:sans-serif;padding:24px">
<p>${outcome.error ? 'Sign-in failed. You can close this window.' : 'Signed in. You can close this window.'}</p>
<script>
  (function () {
    var msg = ${json};
    try {
      if (window.opener) window.opener.postMessage(msg, window.location.origin);
    } catch (e) {}
    setTimeout(function () { window.close(); }, 300);
  })();
</script></body></html>`);
  }

  if (outcome.error) {
    return res.redirect(`/login?error=${encodeURIComponent('hubspot_auth_failed')}`);
  }
  if (outcome.pendingApproval) {
    return res.redirect('/pending-approval');
  }
  res.redirect(pending?.redirect || '/');
}

interface HubSpotOwner {
  id: string;
  email: string;
  firstName?: string;
  lastName?: string;
  userId?: number;
}

async function lookupOwner(accessToken: string, email: string): Promise<HubSpotOwner | null> {
  try {
    const response = await fetch(
      `https://api.hubapi.com/crm/v3/owners?email=${encodeURIComponent(email)}&limit=1`,
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return null;
    const data = await response.json();
    return data.results?.[0] || null;
  } catch {
    return null;
  }
}

/**
 * Create or update the org/portal/membership/owner-mapping for this HubSpot
 * user + account. Returns the org to make active and whether the user can
 * use it right away.
 */
async function provisionHubSpotAccount(
  authUserId: string,
  info: HubSpotTokenInfo,
  tokens: TokenResponse,
  owner: HubSpotOwner | null,
): Promise<{ organizationId: string; active: boolean; isNew: boolean }> {
  const hubId = String(info.hub_id);
  const tokenFields = {
    accessToken: tokens.access_token,
    refreshToken: tokens.refresh_token,
    tokenExpiresAt: new Date(Date.now() + tokens.expires_in * 1000),
    lastTokenRefresh: new Date(),
    status: 'connected' as const,
    lastError: null,
    // Switch legacy private-app portals onto the public app's credentials.
    clientId: null,
    clientSecret: null,
    hubDomain: info.hub_domain,
    updatedAt: new Date(),
  };

  return db.transaction(async (tx) => {
    let [portal] = await tx.select().from(portals).where(eq(portals.hubspotPortalId, hubId)).limit(1);
    let membership;
    let isNew = false;

    if (!portal) {
      // ---- First install from this HubSpot account ----
      isNew = true;
      const [org] = await tx
        .insert(organizations)
        .values({
          name: info.hub_domain || `HubSpot ${hubId}`,
          slug: `hubspot-${hubId}`,
          status: hubspotAppConfig.autoApproveInstalls ? 'active' : 'pending',
          ownerUserId: authUserId,
        })
        .returning();

      [portal] = await tx
        .insert(portals)
        .values({
          organizationId: org.id,
          name: info.hub_domain || `HubSpot ${hubId}`,
          hubspotPortalId: hubId,
          isPrimary: true,
          installedByAuthUserId: authUserId,
          ...tokenFields,
        })
        .returning();

      [membership] = await tx
        .insert(organizationMemberships)
        .values({ organizationId: org.id, authUserId, role: 'admin', status: 'active' })
        .returning();

      // New HubSpot installs pay through Stripe (see billing-service).
      // A savepoint, so a billing problem can never block the install.
      await tx.transaction(async (sp) => {
        await sp.insert(orgBilling).values({ organizationId: org.id }).onConflictDoNothing();
      }).catch((err) => console.error('[Billing] Could not create billing record:', err?.message));
    } else {
      if (!portal.organizationId) {
        throw new Error(`HubSpot account ${hubId} is registered in Nuage Call but not linked to an organization`);
      }

      // Keep the installer's tokens unless the connection is broken or still
      // on legacy credentials; a rep's token dies if that rep is deactivated.
      const shouldReplaceTokens =
        portal.status !== 'connected' ||
        !portal.refreshToken ||
        !!portal.clientId ||
        portal.installedByAuthUserId === authUserId;
      if (shouldReplaceTokens) {
        await tx
          .update(portals)
          .set({ ...tokenFields, installedByAuthUserId: portal.installedByAuthUserId || authUserId })
          .where(eq(portals.id, portal.id));
      }

      [membership] = await tx
        .select()
        .from(organizationMemberships)
        .where(
          and(
            eq(organizationMemberships.organizationId, portal.organizationId),
            eq(organizationMemberships.authUserId, authUserId),
          ),
        )
        .limit(1);

      if (!membership) {
        const [org] = await tx.select().from(organizations).where(eq(organizations.id, portal.organizationId));
        const [{ value: activeCount }] = await tx
          .select({ value: count() })
          .from(organizationMemberships)
          .where(
            and(
              eq(organizationMemberships.organizationId, portal.organizationId),
              eq(organizationMemberships.status, 'active'),
            ),
          );
        const hasSeat = org?.allowedUsers == null || activeCount < org.allowedUsers;

        [membership] = await tx
          .insert(organizationMemberships)
          .values({
            organizationId: portal.organizationId,
            authUserId,
            role: 'salesperson',
            // HubSpot already proved they belong to this account; only the
            // plan's seat limit can hold them for admin approval.
            status: hasSeat ? 'active' : 'pending_approval',
          })
          .returning();
      }
    }

    // Map the Nuage Call member to their HubSpot owner so owner-based visibility works.
    if (owner?.id) {
      const [existingMapping] = await tx
        .select()
        .from(portalUsers)
        .where(and(eq(portalUsers.portalId, portal.id), eq(portalUsers.membershipId, membership.id)))
        .limit(1);
      if (!existingMapping) {
        await tx.insert(portalUsers).values({
          organizationId: portal.organizationId!,
          portalId: portal.id,
          membershipId: membership.id,
          hubspotOwnerId: String(owner.id),
          hubspotOwnerName: [owner.firstName, owner.lastName].filter(Boolean).join(' ') || owner.email,
        });
      }
    }

    const [org] = await tx.select().from(organizations).where(eq(organizations.id, portal.organizationId!));
    return {
      organizationId: portal.organizationId!,
      active: membership.status === 'active' && org?.status === 'active',
      isNew,
    };
  });
}

