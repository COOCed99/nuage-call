/**
 * App-level configuration for the Nuage Call public HubSpot app.
 *
 * A marketplace app has ONE client id / secret (from the HubSpot developer
 * project), not one per customer portal. Every customer installs the same app
 * through OAuth and we store the resulting per-portal tokens on `portals`.
 *
 * Legacy portals that were connected with their own private-app credentials
 * (portals.client_id / client_secret) keep working until they re-authorize,
 * at which point they are migrated onto the app-level credentials.
 */

export const HUBSPOT_REQUIRED_SCOPES = [
  'oauth',
  'crm.objects.contacts.read',
  'crm.objects.contacts.write',
  'crm.objects.owners.read',
  'crm.lists.read',
  'crm.schemas.contacts.read',
];

// Requested when available; the install still succeeds without them.
export const HUBSPOT_OPTIONAL_SCOPES: string[] = [];

function trimSlash(url: string) {
  return url.replace(/\/+$/, '');
}

export const hubspotAppConfig = {
  get clientId() {
    return process.env.HUBSPOT_CLIENT_ID || '';
  },
  get clientSecret() {
    return process.env.HUBSPOT_CLIENT_SECRET || '';
  },
  get appId() {
    return process.env.HUBSPOT_APP_ID || '';
  },
  get baseUrl() {
    return trimSlash(process.env.BASE_URL || 'http://localhost:5000');
  },
  /** Redirect URL registered in the HubSpot project (app-hsmeta.json). */
  get redirectUri() {
    return process.env.HUBSPOT_REDIRECT_URI || `${this.baseUrl}/api/auth/hubspot/callback`;
  },
  /** Legacy per-portal "Connect" callback, kept for existing admin flow. */
  get legacyRedirectUri() {
    return `${this.baseUrl}/auth/hubspot/callback`;
  },
  get isConfigured() {
    return !!(this.clientId && this.clientSecret);
  },
  /** New HubSpot installs create an org; should it be active immediately? */
  get autoApproveInstalls() {
    return process.env.HUBSPOT_AUTO_APPROVE_INSTALLS === 'true';
  },
  /**
   * Historically Nuage Call logged calls/SMS into EVERY connected portal across
   * EVERY organization where the phone number matched. That is a cross-tenant
   * data leak for a marketplace app, so it is now opt-in.
   */
  get crossOrgLogging() {
    return process.env.HUBSPOT_CROSS_ORG_LOGGING === 'true';
  },
};

export function credentialsForPortal(portal: { clientId: string | null; clientSecret: string | null }) {
  if (portal.clientId && portal.clientSecret) {
    return { clientId: portal.clientId, clientSecret: portal.clientSecret };
  }
  if (!hubspotAppConfig.isConfigured) {
    throw new Error('HUBSPOT_CLIENT_ID / HUBSPOT_CLIENT_SECRET are not configured');
  }
  return { clientId: hubspotAppConfig.clientId, clientSecret: hubspotAppConfig.clientSecret };
}
