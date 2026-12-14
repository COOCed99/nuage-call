/**
 * Backend for Nuage Call surfaces that live inside HubSpot.
 *
 * hubspotExtensionRouter  (/api/hubspot/ext/*)
 *   Called by the CRM record card via hubspot.fetch(). HubSpot signs every
 *   request with the app's client secret (X-HubSpot-Signature-v3) and appends
 *   portalId / userId / userEmail / appId query params. There is no Nuage Call
 *   session here: identity comes from the verified signature.
 *
 * hubspotCallingRouter    (/api/hubspot/calling/*)
 *   Called by the calling-widget iframe, authenticated like the rest of the
 *   app (embed bearer token or session).
 */
import { Router, type Request, type Response, type NextFunction } from 'express';
import crypto from 'crypto';
import { and, desc, eq, gte, inArray, isNull } from 'drizzle-orm';
import { db } from './db';
import {
  authUsers,
  callEvents,
  conversations,
  messages,
  organizationMemberships,
  portals,
  voicemails,
} from '@shared/schema';
import { hubspotAppConfig } from './hubspot-app-config';
import { hubspotService } from './hubspot-service';
import { generatePhoneVariants, toE164 } from './phone-utils';

/** Every form a number may be stored in our database: E.164 (+1...), plus HubSpot's search variants. */
function storedPhoneVariants(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];
  return Array.from(new Set([toE164(trimmed), trimmed, ...generatePhoneVariants(trimmed)]));
}
import { requireRole } from './rbac';
import { storage } from './storage';

// ---------------------------------------------------------------------------
// Signature v3 verification
// https://developers.hubspot.com/docs/api/webhooks/validating-requests
// ---------------------------------------------------------------------------

const MAX_SIGNATURE_AGE_MS = 5 * 60 * 1000;

// HubSpot signs the URI with these characters decoded.
const URI_DECODE: Record<string, string> = {
  '%3A': ':', '%2F': '/', '%3F': '?', '%40': '@', '%21': '!', '%24': '$',
  '%27': "'", '%28': '(', '%29': ')', '%2A': '*', '%2C': ',', '%3B': ';',
};

function decodeForSignature(uri: string) {
  return uri.replace(/%3A|%2F|%3F|%40|%21|%24|%27|%28|%29|%2A|%2C|%3B/gi, (m) => URI_DECODE[m.toUpperCase()]);
}

export function verifyHubSpotSignatureV3(req: Request, res: Response, next: NextFunction) {
  const signature = req.header('x-hubspot-signature-v3');
  const timestamp = req.header('x-hubspot-request-timestamp');
  if (!signature || !timestamp || !hubspotAppConfig.clientSecret) {
    return res.status(401).json({ error: 'Missing HubSpot signature' });
  }
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(Date.now() - ts) > MAX_SIGNATURE_AGE_MS) {
    return res.status(401).json({ error: 'Stale HubSpot signature' });
  }

  const rawBody = req.rawBody ? Buffer.from(req.rawBody as Buffer).toString('utf8') : '';
  // HubSpot signs the URL it called. Accept BASE_URL and the host the request
  // actually arrived on, so the card keeps working while moving domains.
  const host = req.get('host');
  const bases = new Set([hubspotAppConfig.baseUrl]);
  if (host && /^[a-z0-9.-]+(:\d+)?$/i.test(host)) bases.add(`https://${host}`);
  const b = Buffer.from(signature);
  const valid = Array.from(bases).some((base) => {
    const uri = decodeForSignature(`${base}${req.originalUrl}`);
    const source = `${req.method}${uri}${rawBody}${timestamp}`;
    const a = Buffer.from(crypto.createHmac('sha256', hubspotAppConfig.clientSecret).update(source).digest('base64'));
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  });
  if (!valid) {
    return res.status(401).json({ error: 'Invalid HubSpot signature' });
  }
  next();
}

/** Resolve the Nuage Call org + member behind a signed hubspot.fetch request. */
async function resolveHubSpotCaller(req: Request) {
  const hubId = String(req.query.portalId || '');
  const email = String(req.query.userEmail || '').toLowerCase();
  if (!hubId) return { error: 'missing_portal' as const };

  const [portal] = await db.select().from(portals).where(eq(portals.hubspotPortalId, hubId)).limit(1);
  if (!portal?.organizationId) return { error: 'not_installed' as const };

  const [member] = email
    ? await db
        .select({ membership: organizationMemberships })
        .from(organizationMemberships)
        .innerJoin(authUsers, eq(authUsers.id, organizationMemberships.authUserId))
        .where(
          and(
            eq(organizationMemberships.organizationId, portal.organizationId),
            eq(authUsers.email, email),
            eq(organizationMemberships.status, 'active'),
          ),
        )
        .limit(1)
    : [];

  return { portal, organizationId: portal.organizationId, membership: member?.membership || null };
}

// ---------------------------------------------------------------------------
// Which contact each user has open in HubSpot
// ---------------------------------------------------------------------------
// The calling SDK doesn't tell the calling window which record the user is on,
// but the Nuage Call record card loads whenever a contact is opened. The card
// reports the contact here and the calling window polls for it. In-memory is
// fine: it's a "right now" hint, not data.

interface ViewingContact {
  id: string;
  properties: Record<string, string>;
  hubspotPortalId: string;
  at: number;
}
const viewingByMember = new Map<string, ViewingContact>();
const VIEWING_TTL_MS = 2 * 60 * 60 * 1000;

function rememberViewing(membershipId: string, req: Request) {
  const objectId = String(req.query.objectId || '');
  if (!/^\d+$/.test(objectId)) return;
  const pick = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string).slice(0, 200) : '');
  viewingByMember.set(membershipId, {
    id: objectId,
    properties: {
      firstname: pick('firstname'),
      lastname: pick('lastname'),
      phone: pick('phone'),
      mobilephone: pick('mobilephone'),
      company: pick('company'),
      email: pick('email'),
      jobtitle: pick('jobtitle'),
    },
    hubspotPortalId: String(req.query.portalId || ''),
    at: Date.now(),
  });
}

export const hubspotExtensionRouter = Router();
hubspotExtensionRouter.use(verifyHubSpotSignatureV3);

/**
 * GET /api/hubspot/ext/contact-activity?phone=...&mobilephone=...
 * Recent Nuage Call calls, texts and voicemails for the contact on screen.
 */
hubspotExtensionRouter.get('/contact-activity', async (req, res) => {
  try {
    const caller = await resolveHubSpotCaller(req);
    if ('error' in caller) {
      return res.json({ status: caller.error, appUrl: hubspotAppConfig.baseUrl });
    }
    if (!caller.membership) {
      // HubSpot user hasn't signed in to Nuage Call yet (or is awaiting approval).
      return res.json({ status: 'not_linked', appUrl: hubspotAppConfig.baseUrl });
    }
    rememberViewing(caller.membership.id, req);

    const rawPhones = [req.query.phone, req.query.mobilephone]
      .filter((p): p is string => typeof p === 'string' && p.trim().length > 0);
    const variants = Array.from(new Set(rawPhones.flatMap((p) => storedPhoneVariants(p))));
    if (variants.length === 0) {
      return res.json({ status: 'ok', calls: [], texts: [], voicemails: [], appUrl: hubspotAppConfig.baseUrl });
    }

    const orgId = caller.organizationId;
    const [calls, convs, vms] = await Promise.all([
      storage.getCallEvents(orgId, 10, variants),
      db
        .select({ id: conversations.id })
        .from(conversations)
        .where(and(eq(conversations.organizationId, orgId), inArray(conversations.phoneNumber, variants))),
      db
        .select()
        .from(voicemails)
        .where(
          and(
            eq(voicemails.organizationId, orgId),
            inArray(voicemails.fromNumber, variants),
            eq(voicemails.isDeleted, false),
          ),
        )
        .orderBy(desc(voicemails.timestamp))
        .limit(5),
    ]);

    const texts = convs.length
      ? await db
          .select({
            id: messages.id,
            direction: messages.direction,
            body: messages.body,
            status: messages.status,
            timestamp: messages.timestamp,
          })
          .from(messages)
          .where(and(eq(messages.organizationId, orgId), inArray(messages.conversationId, convs.map((c) => c.id))))
          .orderBy(desc(messages.timestamp))
          .limit(10)
      : [];

    res.json({
      status: 'ok',
      appUrl: hubspotAppConfig.baseUrl,
      calls: calls.map((c) => ({
        id: c.id,
        direction: c.direction,
        status: c.status,
        durationSeconds: c.durationSeconds ?? c.duration ?? 0,
        timestamp: c.timestamp,
        hasRecording: !!c.recordingUrl,
      })),
      texts,
      voicemails: vms.map((v) => ({
        id: v.id,
        durationSeconds: v.durationSeconds,
        transcription: v.transcription,
        timestamp: v.timestamp,
      })),
    });
  } catch (error: any) {
    console.error('[HubSpot ext] contact-activity failed:', error);
    res.status(500).json({ error: 'Failed to load Nuage Call activity' });
  }
});

// ---------------------------------------------------------------------------
// Calling widget helpers
// ---------------------------------------------------------------------------

export const hubspotCallingRouter = Router();

/**
 * GET /api/hubspot/calling/contact-by-phone?phone=+15551234567
 * Caller lookup for the calling widget. Uses the same phone-aware search as
 * inbound call routing (tries the formats HubSpot tokenizes, on phone and
 * mobilephone); HubSpot's free-text search misses numbers stored as
 * "555.123.4567". Searches the portals of the caller's active organization.
 */
hubspotCallingRouter.get(
  '/contact-by-phone',
  requireRole('platform_admin', 'admin', 'salesperson'),
  async (req, res) => {
    const phone = typeof req.query.phone === 'string' ? req.query.phone : '';
    if (phone.replace(/\D/g, '').length < 7) {
      return res.status(400).json({ error: 'Missing phone' });
    }
    try {
      const orgPortals = await storage.getPortals(req.orgContext!.organizationId);
      for (const portal of orgPortals) {
        if (!portal.accessToken) continue;
        try {
          const contact = await hubspotService.searchContactByPhone(portal, phone);
          if (contact) {
            return res.json({
              contact: {
                ...contact,
                portalId: portal.id,
                portalName: portal.name,
                hubspotPortalId: portal.hubspotPortalId,
              },
            });
          }
        } catch (err: any) {
          console.error(`[Calling lookup] ${portal.name}:`, err?.message);
        }
      }
      res.json({ contact: null });
    } catch (error: any) {
      console.error('[Calling lookup] failed:', error?.message);
      res.status(500).json({ error: 'Lookup failed' });
    }
  },
);

/**
 * GET /api/hubspot/calling/viewing
 * The contact this user most recently opened in HubSpot (reported by the
 * record card), or null.
 */
hubspotCallingRouter.get(
  '/viewing',
  requireRole('platform_admin', 'admin', 'salesperson'),
  (req, res) => {
    const v = viewingByMember.get(req.orgContext!.membershipId);
    if (!v || Date.now() - v.at > VIEWING_TTL_MS) return res.json({ contact: null });
    res.json({ contact: v });
  },
);

/**
 * POST /api/hubspot/calling/link-inbound { fromNumber, engagementId }
 * Inbound calls are logged automatically by /voice/status. When the call is
 * answered in HubSpot's widget, HubSpot has already created an engagement, so
 * link it to our call_events row and /voice/status updates it instead of
 * logging a duplicate. (The browser only sees the child-leg CallSid, so we
 * match the most recent ringing/in-progress inbound call from that number.)
 */
hubspotCallingRouter.post(
  '/link-inbound',
  requireRole('platform_admin', 'admin', 'salesperson'),
  async (req, res) => {
    const { fromNumber, engagementId } = req.body || {};
    if (typeof fromNumber !== 'string' || !fromNumber) {
      return res.status(400).json({ error: 'Missing fromNumber' });
    }
    if (typeof engagementId !== 'string' && typeof engagementId !== 'number') {
      return res.status(400).json({ error: 'Missing engagementId' });
    }
    const variants = storedPhoneVariants(fromNumber);
    const since = new Date(Date.now() - 5 * 60 * 1000);
    const [event] = await db
      .select()
      .from(callEvents)
      .where(
        and(
          eq(callEvents.organizationId, req.orgContext!.organizationId),
          eq(callEvents.direction, 'inbound'),
          inArray(callEvents.fromNumber, variants),
          gte(callEvents.timestamp, since),
          isNull(callEvents.hubspotEngagementId),
        ),
      )
      .orderBy(desc(callEvents.timestamp))
      .limit(1);
    if (!event) return res.status(202).json({ linked: false });
    await db
      .update(callEvents)
      .set({ hubspotEngagementId: String(engagementId) })
      .where(eq(callEvents.id, event.id));
    res.json({ linked: true });
  },
);

/**
 * POST /api/hubspot/calling/outcome { engagementId, hubspotPortalId, outcome, notes }
 * Sets HubSpot's "Call outcome" (and notes) on the call the widget logged.
 */
hubspotCallingRouter.post(
  '/outcome',
  requireRole('platform_admin', 'admin', 'salesperson'),
  async (req, res) => {
    const { engagementId, hubspotPortalId, outcome, notes } = req.body || {};
    if (!/^\d+$/.test(String(engagementId ?? ''))) {
      return res.status(400).json({ error: 'Missing engagementId' });
    }
    if (typeof outcome !== 'string' || !outcome) {
      return res.status(400).json({ error: 'Missing outcome' });
    }
    try {
      const orgPortals = await storage.getPortals(req.orgContext!.organizationId);
      const portal =
        orgPortals.find((p) => p.accessToken && String(p.hubspotPortalId) === String(hubspotPortalId)) ||
        (orgPortals.filter((p) => p.accessToken).length === 1 ? orgPortals.find((p) => p.accessToken) : undefined);
      if (!portal) return res.status(404).json({ error: 'HubSpot portal not connected' });
      await hubspotService.setCallOutcome(
        portal,
        String(engagementId),
        outcome,
        typeof notes === 'string' ? notes.slice(0, 5000) : undefined,
      );
      res.json({ ok: true });
    } catch (error: any) {
      console.error('[Calling outcome] failed:', error?.message);
      res.status(500).json({ error: 'Could not save the call outcome' });
    }
  },
);
