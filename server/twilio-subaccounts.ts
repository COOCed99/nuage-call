/**
 * One Twilio subaccount per organization.
 *
 * Every org that signs up gets its own subaccount (created with the parent
 * account's credentials). Its numbers, Voice SDK app/key, messaging service
 * and texting (A2P 10DLC) registration all live inside that subaccount, so
 * one customer's texting can never affect another's.
 *
 * Orgs created before this existed keep using the parent account
 * (usesMasterAccount = true) until they are migrated by hand.
 *
 * Lookups are synchronous from an in-memory cache, loaded at startup and
 * updated whenever a subaccount or number changes.
 */
import twilio from 'twilio';
import { eq, sql } from 'drizzle-orm';
import { db } from './db';
import { organizationTwilioConfigs, organizations } from '@shared/schema';
import { storage } from './storage';
import { toE164 } from './phone-utils';

export interface OrgSubaccount {
  accountSid: string;
  authToken: string | null;
  apiKeySid: string | null;
  apiKeySecret: string | null;
  twimlAppSid: string | null;
  messagingServiceSid: string | null;
}

const orgSubaccounts = new Map<string, OrgSubaccount>();
const numberOrg = new Map<string, string>(); // E.164 number -> orgId
const provisioning = new Map<string, Promise<OrgSubaccount | null>>();

export const baseUrl = () => process.env.BASE_URL || 'https://call.nuageconcepts.com';

function normalize(phone: string): string {
  return toE164(phone) || phone;
}

/**
 * Client acting inside a subaccount. Uses the subaccount's own credentials:
 * with parent credentials only the 2010 API (numbers, calls, apps) is scoped
 * to the subaccount; Messaging and Trust Hub would act on the parent.
 */
export function subaccountClient(accountSid: string, authToken?: string | null): twilio.Twilio {
  const token = authToken || Array.from(orgSubaccounts.values()).find((s) => s.accountSid === accountSid)?.authToken;
  if (token) return twilio(accountSid, token);
  const parentSid = process.env.TWILIO_ACCOUNT_SID;
  const parentToken = process.env.TWILIO_AUTH_TOKEN;
  if (!parentSid || !parentToken) throw new Error('Twilio parent credentials not configured');
  return twilio(parentSid, parentToken, { accountSid });
}

export function getOrgSubaccount(orgId: string | null | undefined): OrgSubaccount | null {
  return orgId ? orgSubaccounts.get(orgId) ?? null : null;
}

export function getOrgIdForNumber(phone: string | null | undefined): string | null {
  return phone ? numberOrg.get(normalize(phone)) ?? null : null;
}

export function rememberNumber(phone: string, orgId: string) {
  numberOrg.set(normalize(phone), orgId);
}

export function forgetNumber(phone: string) {
  numberOrg.delete(normalize(phone));
}

/** Org whose subaccount owns this AccountSid (from a Twilio webhook body). */
export function getOrgIdForAccountSid(accountSid: string | null | undefined): string | null {
  if (!accountSid) return null;
  for (const [orgId, sub] of Array.from(orgSubaccounts.entries())) {
    if (sub.accountSid === accountSid) return orgId;
  }
  return null;
}

function cacheRow(row: typeof organizationTwilioConfigs.$inferSelect) {
  if (row.usesMasterAccount === false && row.subaccountSid) {
    orgSubaccounts.set(row.organizationId, {
      accountSid: row.subaccountSid,
      authToken: row.subaccountAuthToken,
      apiKeySid: row.apiKeySid,
      apiKeySecret: row.apiKeySecret,
      twimlAppSid: row.twimlAppSid,
      messagingServiceSid: row.messagingServiceSid,
    });
  } else {
    orgSubaccounts.delete(row.organizationId);
  }
}

export async function loadSubaccountCache(): Promise<void> {
  try {
    // Same as migrations/0003_twilio_subaccounts.sql (idempotent)
    await db.execute(sql`
      ALTER TABLE organization_twilio_configs ADD COLUMN IF NOT EXISTS api_key_sid TEXT;
      ALTER TABLE organization_twilio_configs ADD COLUMN IF NOT EXISTS api_key_secret TEXT;
      ALTER TABLE organization_twilio_configs ADD COLUMN IF NOT EXISTS texting_registration JSONB;
    `);
    const rows = await db.select().from(organizationTwilioConfigs);
    rows.forEach(cacheRow);
    const numbers = await storage.getAllNumberAssignments();
    numbers.forEach((n) => n.organizationId && rememberNumber(n.phoneNumber, n.organizationId));
    console.log(`[Subaccounts] Loaded ${orgSubaccounts.size} org subaccounts, ${numberOrg.size} numbers`);
  } catch (err) {
    console.error('[Subaccounts] Failed to load cache:', err);
  }
}

/**
 * Create (or finish creating) the org's subaccount: the account itself, a
 * TwiML app and API key for the calling window, and a messaging service.
 * Safe to call repeatedly; each piece is only created once.
 */
export function ensureOrgSubaccount(orgId: string): Promise<OrgSubaccount | null> {
  const existing = provisioning.get(orgId);
  if (existing) return existing;
  // Never move an org whose numbers already live on the parent account.
  const p = orgUsesSubaccount(orgId)
    .then((ok) => (ok ? provision(orgId) : null))
    .finally(() => provisioning.delete(orgId));
  provisioning.set(orgId, p);
  return p;
}

async function provision(orgId: string): Promise<OrgSubaccount | null> {
  const parentSid = process.env.TWILIO_ACCOUNT_SID;
  const parentToken = process.env.TWILIO_AUTH_TOKEN;
  if (!parentSid || !parentToken) {
    console.warn('[Subaccounts] Twilio not configured; skipping subaccount for', orgId);
    return null;
  }

  let config = await storage.getOrganizationTwilioConfig(orgId);
  if (config && config.usesMasterAccount !== false && config.subaccountSid == null) {
    // An org explicitly on the parent account (pre-subaccount orgs) stays there.
    if (config.status === 'active') return null;
  }

  const [org] = await db.select({ name: organizations.name }).from(organizations).where(eq(organizations.id, orgId));
  const parent = twilio(parentSid, parentToken);

  try {
    let accountSid = config?.subaccountSid ?? null;
    if (!accountSid) {
      const account = await parent.api.v2010.accounts.create({
        friendlyName: `Nuage Call: ${(org?.name || orgId).slice(0, 50)} (${orgId.slice(0, 8)})`,
      });
      accountSid = account.sid;
      const values = {
        subaccountSid: accountSid,
        subaccountAuthToken: account.authToken,
        usesMasterAccount: false,
        status: 'pending' as const,
        lastError: null,
      };
      config = config
        ? await storage.updateOrganizationTwilioConfig(orgId, values)
        : await storage.createOrganizationTwilioConfig({ organizationId: orgId, ...values });
      console.log(`[Subaccounts] Created subaccount for org ${orgId}`);
    }

    const updates: Record<string, any> = {};
    let authToken = config?.subaccountAuthToken ?? null;
    if (!authToken) {
      authToken = (await parent.api.v2010.accounts(accountSid).fetch()).authToken;
      updates.subaccountAuthToken = authToken;
    }
    const sub = subaccountClient(accountSid, authToken);

    if (!config?.twimlAppSid) {
      const app = await sub.applications.create({
        friendlyName: 'Nuage Call phone',
        voiceUrl: `${baseUrl()}/voice/outbound-twiml`,
        voiceMethod: 'POST',
        statusCallback: `${baseUrl()}/voice/status`,
        statusCallbackMethod: 'POST',
      });
      updates.twimlAppSid = app.sid;
    }

    if (!config?.apiKeySid || !config?.apiKeySecret) {
      const key = await sub.newKeys.create({ friendlyName: 'Nuage Call voice tokens' });
      updates.apiKeySid = key.sid;
      updates.apiKeySecret = key.secret;
    }

    if (!config?.messagingServiceSid) {
      const svc = await sub.messaging.v1.services.create({
        friendlyName: 'Nuage Call texting',
        inboundRequestUrl: `${baseUrl()}/sms/inbound`,
        inboundMethod: 'POST',
        statusCallback: `${baseUrl()}/sms/status`,
        useInboundWebhookOnNumber: true,
      });
      updates.messagingServiceSid = svc.sid;
    }

    updates.status = 'active';
    updates.lastError = null;
    updates.lastValidatedAt = new Date();
    const saved = await storage.updateOrganizationTwilioConfig(orgId, updates);
    if (saved) cacheRow(saved);
    return getOrgSubaccount(orgId);
  } catch (err: any) {
    const msg = err?.message || String(err);
    console.error(`[Subaccounts] Provisioning failed for org ${orgId}:`, msg);
    if (config) await storage.updateOrganizationTwilioConfig(orgId, { status: 'error', lastError: msg }).catch(() => {});
    return null;
  }
}

/** Fire-and-forget hook for new org signups. */
export function provisionNewOrg(orgId: string) {
  ensureOrgSubaccount(orgId).catch((err) => console.error('[Subaccounts] provisionNewOrg:', err));
}

/**
 * Whether this org should get numbers in its own subaccount. True for orgs
 * that already have one, or that have no numbers yet (new orgs, or orgs
 * whose provisioning failed earlier). Orgs already using parent-account
 * numbers stay on the parent so calling keeps working.
 */
export async function orgUsesSubaccount(orgId: string): Promise<boolean> {
  if (getOrgSubaccount(orgId)) return true;
  const config = await storage.getOrganizationTwilioConfig(orgId);
  if (config?.usesMasterAccount === false) return true;
  const numbers = await storage.getNumberAssignments(orgId);
  return numbers.length === 0;
}
