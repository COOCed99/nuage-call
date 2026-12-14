import type { Express } from "express";
import { createServer, type Server } from "http";
import { storage } from "./storage";
import { requireAuth, getUserId } from "./passport-middleware";
import { requireRole } from "./rbac";
import { authRouter } from "./auth-routes";
import { onboardingRouter } from "./onboarding-routes";
import { oauthRouter } from "./oauth-routes";
import { hubspotOAuthRouter } from "./hubspot-oauth-routes";
import { hubspotExtensionRouter, hubspotCallingRouter } from "./hubspot-extension-routes";
import { hubspotAppConfig } from "./hubspot-app-config";
import { adminRouter } from "./admin-routes";
import { impersonationRouter } from "./impersonation-routes";
import { routingService } from "./routing-service";
import { hubspotService } from "./hubspot-service";
import { BackgroundLookupCache } from "./background-lookup-cache";
import { retryService } from "./retry-service";
import { twilioService } from "./twilio-service";
import { twimlGenerator } from "./twiml-generator";
import { ivrValidator } from "./ivr-validator";
import { convertIvrFlowToStudioFlow } from "./studio-flow-converter";
import { 
  insertPortalSchema,
  insertUserSchema,
  insertPortalUserSchema,
  insertNumberAssignmentSchema,
  insertRoutingRuleSchema,
  insertUsageLogSchema,
  insertCallEventSchema,
  insertSmsEventSchema,
  insertBillingConfigSchema,
  insertMessageSchema,
  insertMessageMediaSchema,
  insertIvrFlowSchema,
  insertIvrNodeSchema,
  insertIvrEdgeSchema,
  insertTeamSchema,
  insertTeamMembershipSchema
} from "@shared/schema";
import { z } from "zod";
import crypto from "crypto";
import twilio from "twilio";
import OpenAI from "openai";
import { ObjectStorageService, ObjectNotFoundError } from "./objectStorage";
import { wsNotificationService } from "./websocket-service";
import { pushService } from "./push-service";
import { smsRelayService } from "./sms-relay-service";
import { loadSubaccountCache, getOrgIdForAccountSid } from "./twilio-subaccounts";
import { textingRegistrationRouter, startTextingRegistrationPoller } from "./texting-registration";
import { billingRouter, stripeWebhookRouter } from "./billing-routes";
import { checkUsageAllowed, ensureBillingTables, syncAllSeats } from "./billing-service";

// Secret for HMAC signing - MUST be set via Replit Secrets
const HMAC_SECRET = process.env.HMAC_SECRET;
if (!HMAC_SECRET) {
  throw new Error("HMAC_SECRET must be set as a secret. This is required for secure cryptographic operations.");
}

type ConversationContactInfo = {
  contactName: string;
  hubspotContactId: string;
  portalId: string;
  portalName: string;
  hubspotUrl: string;
};
const conversationContacts = new BackgroundLookupCache<ConversationContactInfo>({
  onError: () => console.warn("[Conversations] Background contact lookup failed; retry deferred"),
});

// OpenAI client for AI flow generation. Optional: without a key the server
// still starts and only the AI IVR generator is unavailable.
const openai = process.env.AI_INTEGRATIONS_OPENAI_API_KEY
  ? new OpenAI({
      apiKey: process.env.AI_INTEGRATIONS_OPENAI_API_KEY,
      baseURL: process.env.AI_INTEGRATIONS_OPENAI_BASE_URL,
    })
  : null;

// Call state cache to securely bind callSid to destination with signed tokens
const outboundCallState = new Map<string, { 
  to: string; 
  from: string; 
  portalId: string | null; 
  organizationId: number;
  token: string;
  timestamp: number;
  callSid?: string;
}>();

// Voice SDK identity context - stores org/caller info when tokens are generated
// Used as fallback when Twilio sends anonymous/suppressed caller IDs
const voiceIdentityContext = new Map<string, {
  organizationId: number;
  membershipId: string;
  phoneNumber: string;
  portalId: string | null;
  timestamp: number;
}>();

// Contact lookup cache - stores resolved contacts to avoid repeated HubSpot API calls
// Key: portalId:phoneNumber (portal-specific to prevent cross-portal data leakage)
// Value: contact data or null (not found in that specific portal)
const contactLookupCache = new Map<string, {
  data: { name: string; company?: string; hubspotContactId?: string; hubspotUrl?: string; portalId?: string; portalName?: string } | null;
  timestamp: number;
}>();

// Cache TTL: 5 minutes for found contacts, 1 minute for not-found (in case contact is added)
const CONTACT_CACHE_TTL_FOUND = 5 * 60 * 1000;
const CONTACT_CACHE_TTL_NOT_FOUND = 1 * 60 * 1000;

// Clean up expired identity contexts (older than 1 hour) and contact cache
setInterval(() => {
  const now = Date.now();
  const ONE_HOUR = 60 * 60 * 1000;
  for (const [identity, ctx] of voiceIdentityContext.entries()) {
    if (now - ctx.timestamp > ONE_HOUR) {
      voiceIdentityContext.delete(identity);
    }
  }
  // Clean expired contact cache entries
  for (const [key, entry] of contactLookupCache.entries()) {
    const ttl = entry.data ? CONTACT_CACHE_TTL_FOUND : CONTACT_CACHE_TTL_NOT_FOUND;
    if (now - entry.timestamp > ttl) {
      contactLookupCache.delete(key);
    }
  }
}, 10 * 60 * 1000); // Run every 10 minutes

// Helper to enrich items (voicemails or conversations) with HubSpot contact names
async function enrichItemsWithContacts(
  items: any[], 
  organizationId: string, 
  phoneField: string = 'fromNumber'
): Promise<any[]> {
  if (items.length === 0) return items;
  
  try {
    // Get unique phone numbers from items
    const phoneNumbers = [...new Set(items.map(item => item[phoneField]).filter(Boolean))];
    console.log(`[ContactEnrich] Found ${phoneNumbers.length} unique phone numbers to look up:`, phoneNumbers.slice(0, 5));
    if (phoneNumbers.length === 0) return items;
    
    // Get all portals for this organization
    const portals = await storage.getPortals(organizationId);
    console.log(`[ContactEnrich] Found ${portals.length} portals for org ${organizationId}`);
    if (portals.length === 0) return items;
    
    // Build a phone -> contact map by searching across all portals
    const phoneToContact = new Map<string, { name: string; company?: string; hubspotContactId?: string; hubspotUrl?: string }>();
    
    // Process with delay to avoid HubSpot rate limits (max 4 calls/sec, but we're conservative at 2/sec)
    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    
    // Track phones that need API lookup per portal (portal-specific caching)
    // Map: portalId -> list of phones that need lookup for that portal
    const phonesToLookupByPortal = new Map<string, string[]>();
    const checkTime = Date.now();
    let cacheHits = 0;
    
    // For each portal, check which phones are already cached
    for (const portal of portals) {
      const phonesNeeded: string[] = [];
      for (const phone of phoneNumbers) {
        // Check if we already have this contact from another portal
        if (phoneToContact.has(phone)) continue;
        
        // Use portal-specific cache key to prevent cross-portal data leakage
        const cacheKey = `${portal.id}:${phone}`;
        const cached = contactLookupCache.get(cacheKey);
        
        if (cached) {
          const ttl = cached.data ? CONTACT_CACHE_TTL_FOUND : CONTACT_CACHE_TTL_NOT_FOUND;
          if (checkTime - cached.timestamp < ttl) {
            // Cache hit - use cached data
            if (cached.data) {
              phoneToContact.set(phone, cached.data);
              cacheHits++;
            }
            continue;
          }
        }
        phonesNeeded.push(phone);
      }
      if (phonesNeeded.length > 0) {
        phonesToLookupByPortal.set(portal.id, phonesNeeded);
      }
    }
    
    const totalMisses = [...phonesToLookupByPortal.values()].reduce((sum, arr) => sum + arr.length, 0);
    console.log(`[ContactEnrich] Cache: ${cacheHits} hits, ${totalMisses} misses across ${phonesToLookupByPortal.size} portals`);
    
    // Process lookups with rate limiting - use 800ms between calls to respect HubSpot secondly limits
    let apiCallCount = 0;
    for (const portal of portals) {
      // Get the phones that need lookup for this specific portal
      const phonesForPortal = phonesToLookupByPortal.get(portal.id) || [];
      
      for (const phone of phonesForPortal) {
        if (phoneToContact.has(phone)) continue; // Already found in another portal
        
        // Add 800ms delay between API calls to stay well under HubSpot rate limits
        if (apiCallCount > 0) await delay(800);
        apiCallCount++;
        
        let contact = null;
        let retries = 3;
        let backoffMs = 1000;
        
        while (retries > 0) {
          try {
            console.log(`[ContactEnrich] Looking up ${phone} in portal ${portal.name}`);
            contact = await hubspotService.searchContactByPhone(portal, phone);
            break; // Success, exit retry loop
          } catch (err: any) {
            if (err.message?.includes('429')) {
              retries--;
              if (retries > 0) {
                console.log(`[ContactEnrich] Rate limited, waiting ${backoffMs}ms before retry (${retries} retries left)...`);
                await delay(backoffMs);
                backoffMs *= 2; // Exponential backoff: 1s, 2s, 4s
              } else {
                console.error(`[ContactEnrich] Rate limit exhausted for ${phone}, skipping`);
              }
            } else {
              console.error(`[ContactEnrich] Error looking up ${phone}:`, err.message);
              break;
            }
          }
        }
        
        // Use portal-specific cache key to prevent cross-portal data leakage
        const cacheKey = `${portal.id}:${phone}`;
        const cacheTimestamp = Date.now(); // Fresh timestamp for each cache entry
        
        // Process contact if found
        if (contact) {
          // Try HubSpot's calculated name first (most reliable)
          let name = contact.properties?.hs_searchable_calculated_name || '';
          
          // Fallback to firstname + lastname
          if (!name) {
            const firstName = contact.properties?.firstname || '';
            const lastName = contact.properties?.lastname || '';
            name = `${firstName} ${lastName}`.trim();
          }
          
          // Fallback to email prefix if no name
          if (!name && contact.properties?.email) {
            const emailPrefix = contact.properties.email.split('@')[0];
            name = emailPrefix.charAt(0).toUpperCase() + emailPrefix.slice(1);
          }
          
          // Only add if we have a real name - otherwise let phone number show
          if (name) {
            console.log(`[ContactEnrich] Found contact: ${name} for ${phone} in portal ${portal.name}`);
            const contactData = {
              name,
              company: contact.properties?.company || '',
              hubspotContactId: contact.id,
              hubspotUrl: contact.url,
              portalId: portal.id,
              portalName: portal.name,
            };
            phoneToContact.set(phone, contactData);
            // Cache the result with fresh timestamp (portal-specific)
            contactLookupCache.set(cacheKey, { data: contactData, timestamp: cacheTimestamp });
          } else {
            console.log(`[ContactEnrich] Contact found for ${phone} but no name available`);
            contactLookupCache.set(cacheKey, { data: null, timestamp: cacheTimestamp });
          }
        } else {
          console.log(`[ContactEnrich] No contact found for ${phone} in portal ${portal.name}`);
          // Cache the not-found result (with shorter TTL) - portal-specific
          contactLookupCache.set(cacheKey, { data: null, timestamp: cacheTimestamp });
        }
      }
    }
    
    console.log(`[ContactEnrich] Resolved ${phoneToContact.size} contacts out of ${phoneNumbers.length} phone numbers`);
    
    // Enrich items with contact data, including portal info for multi-portal display
    const enrichedItems = items.map(item => {
      const phone = item[phoneField];
      const contactData = phoneToContact.get(phone);
      const enrichedName = contactData?.name || item.contactName || null;
      const enrichedUrl = contactData?.hubspotUrl || null;
      
      return {
        ...item,
        contactName: enrichedName,
        contactCompany: contactData?.company || null,
        hubspotContactId: contactData?.hubspotContactId || item.hubspotContactId || null,
        hubspotUrl: enrichedUrl,
        contactPortalId: contactData?.portalId || item.portalId || null,
        contactPortalName: contactData?.portalName || null,
      };
    });
    
    return enrichedItems;
  } catch (error) {
    console.error('Error enriching items with contacts:', error);
    return items; // Return original items if enrichment fails
  }
}

// Helper wrapper for voicemails (uses fromNumber field)
async function enrichVoicemailsWithContacts(voicemails: any[], organizationId: string): Promise<any[]> {
  return enrichItemsWithContacts(voicemails, organizationId, 'fromNumber');
}

// Helper wrapper for conversations (uses phoneNumber field)
async function enrichConversationsWithContacts(conversations: any[], organizationId: string): Promise<any[]> {
  return enrichItemsWithContacts(conversations, organizationId, 'phoneNumber');
}

// Helper wrapper for call events - looks up contact based on direction
// For inbound calls, look up fromNumber (caller); for outbound calls, look up toNumber (callee)
async function enrichCallEventsWithContacts(callEvents: any[], organizationId: string): Promise<any[]> {
  if (callEvents.length === 0) return callEvents;
  
  try {
    // Get all unique phone numbers that need lookup
    const phonesToLookup = new Set<string>();
    for (const event of callEvents) {
      // For each call, we want to show the OTHER party's name
      const contactPhone = event.direction === 'inbound' ? event.fromNumber : event.toNumber;
      if (contactPhone) {
        phonesToLookup.add(contactPhone);
      }
    }
    
    const phoneNumbers = [...phonesToLookup];
    if (phoneNumbers.length === 0) return callEvents;
    
    console.log(`[CallEnrich] Found ${phoneNumbers.length} unique phone numbers to look up`);
    
    // Get all portals for this organization
    const portals = await storage.getPortals(organizationId);
    if (portals.length === 0) return callEvents;
    
    // Build a phone -> contact map using the existing cache infrastructure
    const phoneToContact = new Map<string, { name: string; company?: string; hubspotContactId?: string; hubspotUrl?: string; portalId?: string; portalName?: string }>();
    
    const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const checkTime = Date.now();
    
    // Check cache first - use portal-specific cache keys
    const phonesToLookupByPortal = new Map<string, string[]>();
    let cacheHits = 0;
    
    for (const portal of portals) {
      const phonesNeeded: string[] = [];
      for (const phone of phoneNumbers) {
        if (phoneToContact.has(phone)) continue;
        
        // Use portal-specific cache key
        const cacheKey = `${portal.id}:${phone}`;
        const cached = contactLookupCache.get(cacheKey);
        
        if (cached) {
          const ttl = cached.data ? CONTACT_CACHE_TTL_FOUND : CONTACT_CACHE_TTL_NOT_FOUND;
          if (checkTime - cached.timestamp < ttl) {
            if (cached.data) {
              phoneToContact.set(phone, cached.data);
              cacheHits++;
            }
            continue;
          }
        }
        phonesNeeded.push(phone);
      }
      if (phonesNeeded.length > 0) {
        phonesToLookupByPortal.set(portal.id, phonesNeeded);
      }
    }
    
    const totalMisses = [...phonesToLookupByPortal.values()].reduce((sum, arr) => sum + arr.length, 0);
    console.log(`[CallEnrich] Cache: ${cacheHits} hits, ${totalMisses} misses`);
    
    // Look up uncached phones - portal-specific
    let apiCallCount = 0;
    for (const portal of portals) {
      const phonesForPortal = phonesToLookupByPortal.get(portal.id) || [];
      
      for (const phone of phonesForPortal) {
        if (phoneToContact.has(phone)) continue;
        
        if (apiCallCount > 0) await delay(800);
        apiCallCount++;
        
        try {
          const contact = await hubspotService.searchContactByPhone(portal, phone);
          // Use portal-specific cache key
          const cacheKey = `${portal.id}:${phone}`;
          const cacheTimestamp = Date.now();
          
          if (contact) {
            let name = contact.properties?.hs_searchable_calculated_name || '';
            if (!name) {
              const firstName = contact.properties?.firstname || '';
              const lastName = contact.properties?.lastname || '';
              name = `${firstName} ${lastName}`.trim();
            }
            if (!name && contact.properties?.email) {
              name = contact.properties.email.split('@')[0];
            }
            
            if (name) {
              const contactData = {
                name,
                company: contact.properties?.company || '',
                hubspotContactId: contact.id,
                hubspotUrl: contact.url,
                portalId: portal.id,
                portalName: portal.name,
              };
              phoneToContact.set(phone, contactData);
              contactLookupCache.set(cacheKey, { data: contactData, timestamp: cacheTimestamp });
            } else {
              contactLookupCache.set(cacheKey, { data: null, timestamp: cacheTimestamp });
            }
          } else {
            contactLookupCache.set(cacheKey, { data: null, timestamp: cacheTimestamp });
          }
        } catch (err: any) {
          console.error(`[CallEnrich] Error looking up ${phone}:`, err.message);
        }
      }
    }
    
    console.log(`[CallEnrich] Resolved ${phoneToContact.size} contacts`);
    
    // Enrich call events with portal info
    return callEvents.map(event => {
      const contactPhone = event.direction === 'inbound' ? event.fromNumber : event.toNumber;
      const contactData = phoneToContact.get(contactPhone);
      
      return {
        ...event,
        contactName: contactData?.name || null,
        contactCompany: contactData?.company || null,
        hubspotContactId: contactData?.hubspotContactId || null,
        hubspotUrl: contactData?.hubspotUrl || null,
        contactPortalId: contactData?.portalId || event.portalId || null,
        contactPortalName: contactData?.portalName || null,
      };
    });
  } catch (error) {
    console.error('Error enriching call events with contacts:', error);
    return callEvents;
  }
}

function generateOutboundToken(callSid: string, to: string, from: string, portalId: string | null): string {
  const timestamp = Date.now();
  const payload = `${callSid}|${timestamp}|${to}|${from}|${portalId || ''}`;
  const hmac = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('base64url');
  return `${callSid}.${timestamp}.${hmac}`;
}

function validateOutboundToken(token: string, callSid: string, to: string, from: string, portalId: string | null): boolean {
  try {
    const [tokenCallSid, timestamp, hmac] = token.split('.');
    
    // Verify callSid matches
    if (tokenCallSid !== callSid) return false;
    
    // Verify not expired (2 minutes)
    const tokenTimestamp = parseInt(timestamp);
    if (Date.now() - tokenTimestamp > 2 * 60 * 1000) return false;
    
    // Verify HMAC
    const payload = `${callSid}|${timestamp}|${to}|${from}|${portalId || ''}`;
    const expectedHmac = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('base64url');
    
    return hmac === expectedHmac;
  } catch {
    return false;
  }
}

/**
 * Organizations whose HubSpot portals may receive a call/SMS log or be searched
 * for a contact. Legacy behaviour fanned out to EVERY org on the platform,
 * which leaks one customer's activity into another customer's CRM. That is a
 * HubSpot marketplace blocker, so it now requires HUBSPOT_CROSS_ORG_LOGGING=true
 * (only appropriate when every org on the deployment belongs to one company).
 */
/** Portal shape safe to send to the browser: never tokens or client secrets. */
function toPublicPortal<T extends Record<string, any>>(portal: T) {
  const { accessToken, refreshToken, clientSecret, ...rest } = portal;
  return {
    ...rest,
    hasCustomCredentials: !!(portal.clientId && clientSecret),
    isConnected: !!accessToken && portal.status === 'connected',
  };
}

async function orgsForHubSpotFanout(organizationId: string | null | undefined): Promise<{ id: string }[]> {
  if (hubspotAppConfig.crossOrgLogging) {
    return storage.getAllOrganizations();
  }
  return organizationId ? [{ id: organizationId }] : [];
}

export async function registerRoutes(app: Express): Promise<Server> {
  await loadSubaccountCache();
  startTextingRegistrationPoller();
  app.use('/api/texting-registration', textingRegistrationRouter);
  // ===== CUSTOM AUTHENTICATION ROUTES =====
  // Note: These will eventually replace Replit Auth
  app.use('/api/auth', authRouter);
  app.use('/api/auth', hubspotOAuthRouter);
  app.use('/api/auth', oauthRouter);
  // hubspot.fetch() calls from the CRM card (HubSpot-signed, no session)
  app.use('/api/hubspot/ext', hubspotExtensionRouter);
  // Calling-widget helpers (session or embed bearer token)
  app.use('/api/hubspot/calling', hubspotCallingRouter);
  app.use('/api/onboarding', onboardingRouter);
  app.use('/api/admin', adminRouter);
  app.use('/api/impersonation', impersonationRouter);
  app.use('/api/subscription', billingRouter);
  app.use('/api/stripe/webhook', stripeWebhookRouter);
  ensureBillingTables()
    .then(() => console.log('[Billing] Tables ready'))
    .catch((e) => console.error('[Billing] Could not create billing tables:', e?.message));
  setInterval(() => {
    syncAllSeats().catch((e) => console.error('[Billing] Seat sync failed:', e?.message));
  }, 60 * 60 * 1000);

  // ===== AUTHENTICATION (Replit Auth - REMOVED) =====
  // Replit Auth has been replaced with custom Passport.js authentication
  // All routes now use Passport sessions via requireAuth middleware

  // Legacy auth user endpoint (DEPRECATED - use custom auth /api/auth/user instead)
  // Commented out to prevent conflicts with new auth system
  // app.get('/api/auth/user', isAuthenticated, async (req: any, res) => {
  //   try {
  //     const userId = req.user.claims.sub;
  //     const user = await storage.getAuthUser(userId);
  //     
  //     if (!user) {
  //       // If user not found in DB, return claims from session
  //       // This handles initial login race condition
  //       return res.json({
  //         id: userId,
  //         email: req.user.claims.email,
  //         firstName: req.user.claims.first_name,
  //         lastName: req.user.claims.last_name,
  //         profileImageUrl: req.user.claims.profile_image_url,
  //       });
  //     }
  //     
  //     res.json(user);
  //   } catch (error) {
  //     console.error("Error fetching user:", error);
  //     res.status(500).json({ message: "Failed to fetch user" });
  //   }
  // });

  // ===== OBJECT STORAGE (for MMS file uploads) =====
  // Referenced from javascript_object_storage blueprint
  
  // Get upload URL for file uploads (authenticated users only)
  app.post("/api/objects/upload", requireAuth, async (req: any, res) => {
    try {
      const userId = getUserId(req);
      const objectStorageService = new ObjectStorageService();
      const { uploadURL, objectId } = await objectStorageService.getObjectEntityUploadURL();
      const objectPath = `/objects/uploads/${objectId}`;
      
      res.json({ uploadURL, objectId, objectPath });
    } catch (error) {
      console.error("Error getting upload URL:", error);
      res.status(500).json({ error: "Failed to get upload URL" });
    }
  });

  // Set ACL policy after upload
  app.put("/api/objects/acl", requireAuth, async (req: any, res) => {
    try {
      const { objectId } = req.body;
      if (!objectId) {
        return res.status(400).json({ error: "objectId is required" });
      }

      const userId = getUserId(req);
      const objectStorageService = new ObjectStorageService();
      const objectPath = `/objects/uploads/${objectId}`;
      
      // Set public ACL for MMS attachments (Twilio needs to access them)
      const objectFile = await objectStorageService.getObjectEntityFile(objectPath);
      await objectStorageService.setObjectAclPolicyOnFile(objectFile, {
        owner: userId,
        visibility: "public",
      });

      const fullURL = `/objects/uploads/${objectId}`;
      res.json({ objectPath: fullURL });
    } catch (error) {
      console.error("Error setting object ACL:", error);
      res.status(500).json({ error: "Failed to set object ACL" });
    }
  });

  // Serve uploaded objects (public access for MMS)
  app.get("/objects/:objectPath(*)", async (req, res) => {
    const objectStorageService = new ObjectStorageService();
    try {
      const objectFile = await objectStorageService.getObjectEntityFile(req.path);
      objectStorageService.downloadObject(objectFile, res);
    } catch (error) {
      console.error("Error serving object:", error);
      if (error instanceof ObjectNotFoundError) {
        return res.sendStatus(404);
      }
      return res.sendStatus(500);
    }
  });

  // ===== ORGANIZATION MANAGEMENT =====
  
  // Get user's organization memberships
  app.get('/api/org/memberships', requireAuth, async (req: any, res) => {
    try {
      const userId = getUserId(req);
      const memberships = await storage.getUserMemberships(userId);
      res.json(memberships);
    } catch (error) {
      console.error("Error fetching memberships:", error);
      res.status(500).json({ message: "Failed to fetch organization memberships" });
    }
  });

  // Get all members of an organization (for dropdowns)
  app.get('/api/org/:organizationId/members', requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { organizationId } = req.params;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== organizationId && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ message: "Access denied to this organization" });
      }

      const members = await storage.getOrganizationMembers(organizationId);
      res.json(members);
    } catch (error) {
      console.error("Error fetching organization members:", error);
      res.status(500).json({ message: "Failed to fetch organization members" });
    }
  });

  // Update organization member
  app.patch('/api/org/:organizationId/members/:membershipId', requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { organizationId, membershipId } = req.params;
      const { name, email, role } = req.body;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== organizationId && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ message: "Access denied to this organization" });
      }

      // Validate role if provided
      if (role && !['platform_admin', 'admin', 'salesperson'].includes(role)) {
        return res.status(400).json({ message: "Invalid role. Must be 'admin' or 'salesperson'" });
      }

      const result = await storage.updateOrganizationMember(membershipId, organizationId, { name, email, role });
      
      if (!result.success) {
        return res.status(404).json({ message: result.message || "Member not found" });
      }

      res.json({ success: true });
    } catch (error) {
      console.error("Error updating organization member:", error);
      res.status(500).json({ message: "Failed to update organization member" });
    }
  });

  // Get current active organization
  app.get('/api/org/active', requireAuth, async (req: any, res) => {
    try {
      const userId = getUserId(req);
      const activeOrg = await storage.getUserActiveOrg(userId);
      
      if (!activeOrg) {
        // No active org set, return first membership
        const memberships = await storage.getUserMemberships(userId);
        if (memberships.length === 0) {
          return res.status(404).json({ message: "No organization memberships found" });
        }
        return res.json({ organizationId: memberships[0].organizationId });
      }
      
      res.json(activeOrg);
    } catch (error) {
      console.error("Error fetching active org:", error);
      res.status(500).json({ message: "Failed to fetch active organization" });
    }
  });

  // Get WebSocket auth token
  app.post('/api/ws/auth-token', requireAuth, async (req: any, res) => {
    try {
      const userId = getUserId(req);
      let organizationId: string;
      let membership;
      
      const activeOrg = await storage.getUserActiveOrg(userId);
      
      if (activeOrg) {
        organizationId = activeOrg.organizationId;
        membership = await storage.getUserMembershipByOrg(userId, organizationId);
      } else {
        // No active org set, fall back to first membership (same as /api/org/active)
        const memberships = await storage.getUserMemberships(userId);
        if (memberships.length === 0) {
          return res.status(404).json({ message: "No active organization" });
        }
        membership = memberships[0];
        organizationId = membership.organizationId;
      }
      
      if (!membership) {
        return res.status(403).json({ message: "No membership found" });
      }
      
      const token = wsNotificationService.generateAuthToken(
        userId,
        organizationId,
        membership.role,
        membership.id
      );
      
      res.json({ token });
    } catch (error) {
      console.error("Error generating WebSocket token:", error);
      res.status(500).json({ message: "Failed to generate WebSocket token" });
    }
  });

  // Switch to different organization
  app.post('/api/org/switch', requireAuth, async (req: any, res) => {
    try {
      const userId = getUserId(req);
      const { organizationId } = req.body;

      if (!organizationId || typeof organizationId !== 'string') {
        return res.status(400).json({ message: "organizationId is required" });
      }

      // Verify user has membership in target organization
      const membership = await storage.getUserMembershipByOrg(userId, organizationId);
      if (!membership) {
        return res.status(403).json({ 
          message: "You do not have access to this organization" 
        });
      }

      // Set active organization
      const activeOrg = await storage.setUserActiveOrg(userId, organizationId);
      
      res.json({
        success: true,
        activeOrg,
        membership
      });
    } catch (error) {
      console.error("Error switching organization:", error);
      res.status(500).json({ message: "Failed to switch organization" });
    }
  });

  // Get all organizations (platform admin only)
  app.get('/api/org/all', requireRole("platform_admin"), async (req, res) => {
    try {
      const organizations = await storage.getAllOrganizations();
      res.json(organizations);
    } catch (error) {
      console.error("Error fetching all organizations:", error);
      res.status(500).json({ message: "Failed to fetch organizations" });
    }
  });

  // Alias for platform admin dashboard
  app.get('/api/platform-admin/organizations', requireRole("platform_admin"), async (req, res) => {
    try {
      const organizations = await storage.getAllOrganizations();
      res.json(organizations);
    } catch (error) {
      console.error("Error fetching all organizations:", error);
      res.status(500).json({ message: "Failed to fetch organizations" });
    }
  });

  // Get organization details
  app.get('/api/org/organizations/:id', requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { id } = req.params;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== id && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ message: "Access denied to this organization" });
      }
      
      const organization = await storage.getOrganization(id);
      
      if (!organization) {
        return res.status(404).json({ message: "Organization not found" });
      }

      res.json(organization);
    } catch (error) {
      console.error("Error fetching organization:", error);
      res.status(500).json({ message: "Failed to fetch organization" });
    }
  });

  // Create new organization (platform admin only)
  app.post('/api/org/organizations', requireRole("platform_admin"), async (req, res) => {
    try {
      const { name } = req.body;
      
      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ message: "Organization name is required" });
      }

      const organization = await storage.createOrganization(name.trim());
      res.json(organization);
    } catch (error) {
      console.error("Error creating organization:", error);
      res.status(500).json({ message: "Failed to create organization" });
    }
  });

  // Update organization
  app.put('/api/org/organizations/:id', requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      const { name } = req.body;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== id && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ message: "Access denied to this organization" });
      }
      
      if (!name || typeof name !== 'string' || !name.trim()) {
        return res.status(400).json({ message: "Organization name is required" });
      }

      const organization = await storage.updateOrganization(id, name.trim());
      
      if (!organization) {
        return res.status(404).json({ message: "Organization not found" });
      }

      res.json(organization);
    } catch (error) {
      console.error("Error updating organization:", error);
      res.status(500).json({ message: "Failed to update organization" });
    }
  });

  // Delete organization (platform admin only)
  app.delete('/api/org/organizations/:id', requireRole("platform_admin"), async (req, res) => {
    try {
      await storage.deleteOrganization(req.params.id);
      res.json({ message: "Organization deleted successfully" });
    } catch (error) {
      console.error("Error deleting organization:", error);
      res.status(500).json({ message: "Failed to delete organization" });
    }
  });

  // ===== ORGANIZATION TWILIO CONFIGURATION =====

  // Get organization Twilio config
  app.get('/api/org/:orgId/twilio-config', requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { orgId } = req.params;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== orgId && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ error: "Access denied to this organization" });
      }

      const config = await storage.getOrganizationTwilioConfig(orgId);
      
      if (!config) {
        // Return default config indicating master account usage with actual values from env
        const productionBaseUrl = process.env.BASE_URL || 'http://localhost:5000';
        return res.json({
          organizationId: orgId,
          status: twilioService.isConfigured() ? 'active' : 'pending',
          usesMasterAccount: true,
          subaccountSid: null,
          twimlAppSid: process.env.TWIML_APP_SID || null,
          messagingServiceSid: process.env.TWILIO_MESSAGING_SERVICE_SID || null,
          a2pCampaignSid: process.env.TWILIO_A2P_CAMPAIGN_SID || null,
          a2pBrandSid: process.env.TWILIO_A2P_BRAND_SID || null,
          voiceWebhookUrl: `${productionBaseUrl}/voice/inbound`,
          smsWebhookUrl: `${productionBaseUrl}/sms/inbound`,
          statusCallbackUrl: `${productionBaseUrl}/voice/status`,
        });
      }

      // Mask sensitive fields for security
      res.json({
        ...config,
        subaccountAuthToken: config.subaccountAuthToken ? '********' : null,
      });
    } catch (error) {
      console.error("Error fetching Twilio config:", error);
      res.status(500).json({ error: "Failed to fetch Twilio configuration" });
    }
  });

  // Create organization Twilio config (provision subaccount)
  app.post('/api/org/:orgId/twilio-config', requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { orgId } = req.params;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== orgId && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ error: "Access denied to this organization" });
      }

      // Check if config already exists
      const existing = await storage.getOrganizationTwilioConfig(orgId);
      if (existing) {
        return res.status(400).json({ error: "Twilio configuration already exists for this organization" });
      }

      const { 
        subaccountSid,
        twimlAppSid,
        messagingServiceSid,
        a2pCampaignSid,
        a2pBrandSid,
        voiceWebhookUrl,
        smsWebhookUrl,
        statusCallbackUrl,
        usesMasterAccount = true,
      } = req.body;

      const config = await storage.createOrganizationTwilioConfig({
        organizationId: orgId,
        subaccountSid,
        twimlAppSid,
        messagingServiceSid,
        a2pCampaignSid,
        a2pBrandSid,
        voiceWebhookUrl,
        smsWebhookUrl,
        statusCallbackUrl,
        usesMasterAccount,
        status: 'pending',
      });

      res.status(201).json(config);
    } catch (error) {
      console.error("Error creating Twilio config:", error);
      res.status(500).json({ error: "Failed to create Twilio configuration" });
    }
  });

  // Update organization Twilio config
  app.patch('/api/org/:orgId/twilio-config', requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { orgId } = req.params;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== orgId && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ error: "Access denied to this organization" });
      }

      const existing = await storage.getOrganizationTwilioConfig(orgId);
      
      // If no config exists, create one first
      if (!existing) {
        const config = await storage.createOrganizationTwilioConfig({
          organizationId: orgId,
          ...req.body,
          status: 'pending',
          usesMasterAccount: req.body.usesMasterAccount ?? true,
        });
        return res.json(config);
      }

      const updated = await storage.updateOrganizationTwilioConfig(orgId, req.body);
      
      if (!updated) {
        return res.status(404).json({ error: "Twilio configuration not found" });
      }

      res.json({
        ...updated,
        subaccountAuthToken: updated.subaccountAuthToken ? '********' : null,
      });
    } catch (error) {
      console.error("Error updating Twilio config:", error);
      res.status(500).json({ error: "Failed to update Twilio configuration" });
    }
  });

  // Validate Twilio config (test the credentials)
  app.post('/api/org/:orgId/twilio-config/validate', requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { orgId } = req.params;
      
      // Verify user has access to this organization
      if (req.orgContext!.organizationId !== orgId && req.orgContext!.role !== 'platform_admin') {
        return res.status(403).json({ error: "Access denied to this organization" });
      }

      const config = await storage.getOrganizationTwilioConfig(orgId);
      
      if (!config) {
        // No custom config, test master account
        if (!twilioService.isConfigured()) {
          return res.json({ 
            valid: false, 
            error: "Twilio master account not configured",
            usesMasterAccount: true,
          });
        }
        
        try {
          await twilioService.getIncomingPhoneNumbers();
          return res.json({ valid: true, usesMasterAccount: true });
        } catch (err) {
          return res.json({ 
            valid: false, 
            error: err instanceof Error ? err.message : "Failed to validate",
            usesMasterAccount: true,
          });
        }
      }

      // If using master account
      if (config.usesMasterAccount) {
        if (!twilioService.isConfigured()) {
          await storage.updateOrganizationTwilioConfig(orgId, {
            status: 'error',
            lastError: 'Master account not configured',
          });
          return res.json({ valid: false, error: "Master account not configured" });
        }
        
        try {
          await twilioService.getIncomingPhoneNumbers();
          await storage.updateOrganizationTwilioConfig(orgId, {
            status: 'active',
            lastValidatedAt: new Date(),
            lastError: null,
          });
          return res.json({ valid: true, usesMasterAccount: true });
        } catch (err) {
          const errorMsg = err instanceof Error ? err.message : "Validation failed";
          await storage.updateOrganizationTwilioConfig(orgId, {
            status: 'error',
            lastError: errorMsg,
          });
          return res.json({ valid: false, error: errorMsg });
        }
      }

      // Subaccount validation - test the actual credentials
      if (config.subaccountSid && config.subaccountAuthToken) {
        const result = await twilioService.testCredentials(config.subaccountSid, config.subaccountAuthToken);
        
        if (result.valid) {
          await storage.updateOrganizationTwilioConfig(orgId, {
            status: 'active',
            lastValidatedAt: new Date(),
            lastError: null,
          });
          return res.json({ 
            valid: true, 
            usesMasterAccount: false,
            accountName: result.accountName,
            phoneCount: result.phoneCount,
          });
        } else {
          await storage.updateOrganizationTwilioConfig(orgId, {
            status: 'error',
            lastError: result.error || 'Subaccount validation failed',
          });
          return res.json({ 
            valid: false, 
            error: result.error || 'Subaccount validation failed',
            usesMasterAccount: false,
          });
        }
      }

      // Subaccount SID provided but no auth token
      if (config.subaccountSid && !config.subaccountAuthToken) {
        await storage.updateOrganizationTwilioConfig(orgId, {
          status: 'error',
          lastError: 'Subaccount SID provided but auth token is missing',
        });
        return res.json({ 
          valid: false, 
          error: "Subaccount SID provided but auth token is missing",
          usesMasterAccount: false,
        });
      }

      return res.json({ valid: false, error: "No Twilio credentials configured" });
    } catch (error) {
      console.error("Error validating Twilio config:", error);
      res.status(500).json({ error: "Failed to validate Twilio configuration" });
    }
  });

  // Delete organization Twilio config
  app.delete('/api/org/:orgId/twilio-config', requireRole("platform_admin"), async (req, res) => {
    try {
      const { orgId } = req.params;
      await storage.deleteOrganizationTwilioConfig(orgId);
      res.json({ message: "Twilio configuration deleted successfully" });
    } catch (error) {
      console.error("Error deleting Twilio config:", error);
      res.status(500).json({ error: "Failed to delete Twilio configuration" });
    }
  });

  // ===== TWILIO WEBHOOK DIAGNOSTICS (Platform Admin Only) =====

  // Diagnose current Twilio webhook configuration
  app.get('/api/twilio/diagnose-webhooks', requireRole("platform_admin"), async (req, res) => {
    try {
      if (!twilioService.isConfigured()) {
        return res.status(500).json({ error: "Twilio not configured" });
      }
      // A test deployment that shares the live Twilio account must never repoint
      // every number's webhooks at itself.
      if (process.env.DISABLE_TWILIO_WEBHOOK_SYNC === 'true') {
        return res.status(403).json({ error: "Webhook sync is disabled on this deployment (DISABLE_TWILIO_WEBHOOK_SYNC=true)" });
      }

      const productionBaseUrl = process.env.BASE_URL || 'http://localhost:5000';
      const accountSid = process.env.TWILIO_ACCOUNT_SID;
      
      // Get TwiML App config
      const twimlApp = await twilioService.getTwimlAppConfig();
      
      // Get all phone number configs
      const phoneNumbers = await twilioService.getAllPhoneNumberConfigs();

      // Get IVR flows with Studio SIDs to check if Studio flow URLs are valid
      const studioFlows = await storage.getAllIvrFlowsWithStudioSids();
      const studioFlowMap = new Map<string, string>();
      for (const flow of studioFlows) {
        studioFlowMap.set(flow.phoneNumber, flow.studioFlowSid);
      }

      // Check if URLs are correct
      const twimlAppCorrect = twimlApp?.voiceUrl === `${productionBaseUrl}/voice/outbound-twiml`;
      
      const phoneNumberIssues = phoneNumbers.map(num => {
        const studioFlowSid = studioFlowMap.get(num.phoneNumber);
        const expectedStudioUrl = studioFlowSid 
          ? `https://webhooks.twilio.com/v1/Accounts/${accountSid}/Flows/${studioFlowSid}`
          : null;
        
        // Voice is correct if it's either the standard inbound URL or the expected Studio flow URL
        const voiceCorrect = num.voiceUrl === `${productionBaseUrl}/voice/inbound` ||
          (expectedStudioUrl && num.voiceUrl === expectedStudioUrl);
        const usesStudioFlow = expectedStudioUrl && num.voiceUrl === expectedStudioUrl;
        const smsCorrect = num.smsUrl === `${productionBaseUrl}/api/twilio/sms`;
        return {
          ...num,
          voiceCorrect,
          usesStudioFlow,
          smsCorrect,
          hasIssues: !voiceCorrect || !smsCorrect,
        };
      });

      res.json({
        productionBaseUrl,
        twimlApp: twimlApp ? {
          ...twimlApp,
          isCorrect: twimlAppCorrect,
          expectedVoiceUrl: `${productionBaseUrl}/voice/outbound-twiml`,
        } : null,
        phoneNumbers: phoneNumberIssues,
        summary: {
          twimlAppOk: twimlAppCorrect,
          phoneNumbersTotal: phoneNumbers.length,
          phoneNumbersWithIssues: phoneNumberIssues.filter(n => n.hasIssues).length,
          phoneNumbersWithStudioFlow: phoneNumberIssues.filter(n => n.usesStudioFlow).length,
        }
      });
    } catch (error) {
      console.error("Error diagnosing webhooks:", error);
      res.status(500).json({ error: "Failed to diagnose webhooks" });
    }
  });

  // Fix all Twilio webhooks to point to production URL
  // Preserves Studio flow assignments for phone numbers with published IVR flows
  app.post('/api/twilio/fix-webhooks', requireRole("platform_admin"), async (req, res) => {
    try {
      if (!twilioService.isConfigured()) {
        return res.status(500).json({ error: "Twilio not configured" });
      }

      const productionBaseUrl = process.env.BASE_URL || 'http://localhost:5000';
      const results: any = {
        twimlApp: { updated: false, error: null },
        phoneNumbers: { updated: 0, failed: 0, skippedStudio: 0 },
      };

      // Update TwiML App
      try {
        const success = await twilioService.updateTwimlAppUrl(productionBaseUrl);
        results.twimlApp.updated = success;
      } catch (err) {
        results.twimlApp.error = err instanceof Error ? err.message : 'Unknown error';
      }

      // Get all IVR flows with Studio SIDs to preserve their URLs
      const studioFlows = await storage.getAllIvrFlowsWithStudioSids();
      const studioFlowMap = new Map<string, string>();
      for (const flow of studioFlows) {
        studioFlowMap.set(flow.phoneNumber, flow.studioFlowSid);
      }
      console.log(`[fix-webhooks] Found ${studioFlowMap.size} phone numbers with Studio flows assigned`);

      // Update all phone numbers, preserving Studio flow URLs
      const phoneResult = await twilioService.updateAllPhoneNumberWebhooks(productionBaseUrl, studioFlowMap);
      results.phoneNumbers = phoneResult;

      res.json({
        success: results.twimlApp.updated && results.phoneNumbers.failed === 0,
        productionBaseUrl,
        studioFlowsPreserved: studioFlowMap.size,
        results,
      });
    } catch (error) {
      console.error("Error fixing webhooks:", error);
      res.status(500).json({ error: "Failed to fix webhooks" });
    }
  });

  // Sync all phone numbers to A2P Messaging Service for 10DLC compliance
  // This ensures all numbers can send SMS without 30034 errors
  app.post('/api/twilio/sync-messaging-service', requireRole("platform_admin"), async (req, res) => {
    try {
      if (!twilioService.isConfigured()) {
        return res.status(500).json({ error: "Twilio not configured" });
      }

      const result = await twilioService.syncAllToMessagingService();
      res.json({
        success: true,
        message: `Synced ${result.synced} numbers to Messaging Service. ${result.alreadyInService} already registered, ${result.failed} failed.`,
        ...result,
      });
    } catch (error) {
      console.error("Error syncing to messaging service:", error);
      res.status(500).json({ error: error instanceof Error ? error.message : "Failed to sync to messaging service" });
    }
  });

  // Get Twilio usage records for billing (real costs from Twilio API)
  // Platform admin only - shows master account usage across all organizations
  app.get('/api/twilio/usage', requireRole("platform_admin"), async (req, res) => {
    try {
      if (!twilioService.isConfigured()) {
        return res.status(500).json({ error: "Twilio not configured" });
      }

      // Get year and month from query params, default to current month
      const now = new Date();
      const year = parseInt(req.query.year as string) || now.getFullYear();
      const month = parseInt(req.query.month as string) || (now.getMonth() + 1);

      const usage = await twilioService.getUsageRecords(year, month);
      res.json(usage);
    } catch (error) {
      console.error("Error fetching Twilio usage:", error);
      res.status(500).json({ error: "Failed to fetch usage records" });
    }
  });

  // ===== PLATFORM ADMIN USER MANAGEMENT =====
  
  // Get all portals across all organizations (platform admin only)
  app.get('/api/platform-admin/portals', requireRole("platform_admin"), async (req, res) => {
    try {
      const portals = await storage.getAllPortals();
      res.json(portals);
    } catch (error) {
      console.error("Error fetching all portals:", error);
      res.status(500).json({ message: "Failed to fetch portals" });
    }
  });
  
  // Get all users with memberships and CRM mappings (platform admin only)
  app.get('/api/platform-admin/users', requireRole("platform_admin"), async (req, res) => {
    try {
      const users = await storage.getAllAuthUsersWithMemberships();
      res.json(users);
    } catch (error) {
      console.error("Error fetching all users:", error);
      res.status(500).json({ message: "Failed to fetch users" });
    }
  });

  // Add membership to user (platform admin only)
  app.post('/api/platform-admin/users/:userId/memberships', requireRole("platform_admin"), async (req, res) => {
    try {
      const { userId } = req.params;
      const { organizationId, role } = req.body;

      if (!organizationId || !role) {
        return res.status(400).json({ message: "organizationId and role are required" });
      }

      if (!['platform_admin', 'admin', 'salesperson'].includes(role)) {
        return res.status(400).json({ message: "Invalid role" });
      }

      const membership = await storage.createAuthUserMembership(userId, organizationId, role);
      res.status(201).json(membership);
    } catch (error) {
      console.error("Error creating membership:", error);
      res.status(500).json({ message: "Failed to create membership" });
    }
  });

  // Update membership role (platform admin only)
  app.put('/api/platform-admin/memberships/:membershipId', requireRole("platform_admin"), async (req, res) => {
    try {
      const { membershipId } = req.params;
      const { role } = req.body;

      if (!role || !['platform_admin', 'admin', 'salesperson'].includes(role)) {
        return res.status(400).json({ message: "Invalid role" });
      }

      const membership = await storage.updateAuthUserMembership(membershipId, role);
      
      if (!membership) {
        return res.status(404).json({ message: "Membership not found" });
      }

      res.json(membership);
    } catch (error) {
      console.error("Error updating membership:", error);
      res.status(500).json({ message: "Failed to update membership" });
    }
  });

  // Delete membership (platform admin only)
  app.delete('/api/platform-admin/memberships/:membershipId', requireRole("platform_admin"), async (req, res) => {
    try {
      const { membershipId } = req.params;
      await storage.deleteAuthUserMembership(membershipId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting membership:", error);
      res.status(500).json({ message: "Failed to delete membership" });
    }
  });

  // ===== PORTALS =====
  app.get("/api/portals", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const portals = await storage.getPortals(req.orgContext!.organizationId);
      res.json(portals.map(toPublicPortal));
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch portals" });
    }
  });

  // Get all portals across ALL organizations the user has access to (for multi-org users like platform admins)
  app.get("/api/portals/all", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const authUserId = getUserId(req);
      const allMemberships = await storage.getUserMemberships(authUserId);
      
      // Check if user is a platform admin (has access to ALL organizations)
      const isPlatformAdmin = allMemberships.some(m => m.role === 'platform_admin' && m.status === 'active');
      
      let orgIds: string[];
      
      if (isPlatformAdmin) {
        // Platform admins get all organizations
        const allOrgs = await storage.getAllOrganizations();
        orgIds = allOrgs.map(o => o.id);
        console.log(`[Portals All] Platform admin ${authUserId} fetching portals from ${orgIds.length} organizations`);
      } else {
        // Regular users get only their explicit memberships
        orgIds = [...new Set(allMemberships.map(m => m.organizationId).filter(Boolean))] as string[];
      }
      
      // Fetch portals from all organizations in parallel
      const allPortals = await Promise.all(
        orgIds.map(async (orgId) => {
          const portals = await storage.getPortals(orgId);
          return portals;
        })
      );
      
      // Flatten and return all portals
      const flatPortals = allPortals.flat();
      console.log(`[Portals All] Returning ${flatPortals.length} portals for user ${authUserId}`);
      res.json(flatPortals.map(toPublicPortal));
    } catch (error) {
      console.error('Error fetching all portals:', error);
      res.status(500).json({ error: "Failed to fetch portals" });
    }
  });

  app.post("/api/portals", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertPortalSchema.parse(req.body);
      const portal = await storage.createPortal({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.status(201).json(toPublicPortal(portal));
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create portal" });
    }
  });

  app.patch("/api/portals/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const parsed = insertPortalSchema.partial().parse(req.body);
      // Tokens and connection status only ever come from the OAuth flow.
      const { accessToken: _a, refreshToken: _r, tokenExpiresAt: _e, status: _s, ...data } = parsed;
      
      // Prevent setting isPrimary to false if this is the only portal or last primary
      if (data.isPrimary === false) {
        const allPortals = await storage.getPortals(req.orgContext!.organizationId);
        const primaryCount = allPortals.filter(p => p.isPrimary).length;
        const targetPortal = allPortals.find(p => p.id === req.params.id);
        
        if (targetPortal?.isPrimary && primaryCount === 1) {
          return res.status(400).json({ error: "Cannot remove primary status from the last primary portal. Set another portal as primary first." });
        }
      }
      
      // If setting isPrimary to true, clear other portals' primary status first
      if (data.isPrimary === true) {
        const allPortals = await storage.getPortals(req.orgContext!.organizationId);
        for (const p of allPortals) {
          if (p.id !== req.params.id && p.isPrimary) {
            await storage.updatePortal(p.id, req.orgContext!.organizationId, { isPrimary: false });
          }
        }
      }
      
      const portal = await storage.updatePortal(req.params.id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }
      res.json(toPublicPortal(portal));
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to update portal" });
    }
  });

  app.delete("/api/portals/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      await storage.deletePortal(req.params.id, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete portal" });
    }
  });

  // Health check for HubSpot portal connection
  app.get("/api/portals/:id/health", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      let portal;
      if (req.orgContext!.role === 'platform_admin') {
        const allPortals = await storage.getAllPortals();
        portal = allPortals.find(p => p.id === req.params.id);
      } else {
        portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      }
      
      if (!portal) {
        return res.status(404).json({ healthy: false, error: "Portal not found" });
      }

      if (!portal.accessToken) {
        return res.json({ healthy: false, error: "No access token configured", portalName: portal.name });
      }

      console.log(`[Portal Health] Testing connection for portal: ${portal.name}`);
      
      // Try to fetch contacts (minimal request) to verify the token works
      const owners = await hubspotService.getOwners(portal);
      console.log(`[Portal Health] Successfully connected to ${portal.name}, found ${owners.length} owners`);
      
      res.json({ 
        healthy: true, 
        portalName: portal.name,
        hubspotPortalId: portal.hubspotPortalId,
        ownersCount: owners.length,
        message: "Successfully connected to HubSpot API"
      });
    } catch (error: any) {
      console.error(`[Portal Health] Connection failed for portal ${req.params.id}:`, error);
      res.json({ 
        healthy: false, 
        error: error.message || "Failed to connect to HubSpot",
        hint: "Check that the access token is valid and the Private App has the required scopes (CRM > Contacts, CRM > Owners)"
      });
    }
  });

  // Get HubSpot owners for a portal
  app.get("/api/portals/:id/owners", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      // Platform admins can access any portal, others only their org's portals
      let portal;
      if (req.orgContext!.role === 'platform_admin') {
        const allPortals = await storage.getAllPortals();
        portal = allPortals.find(p => p.id === req.params.id);
      } else {
        portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      }
      
      if (!portal) {
        console.log(`[HubSpot Owners] Portal not found: ${req.params.id}, user org: ${req.orgContext!.organizationId}`);
        return res.status(404).json({ error: "Portal not found" });
      }

      const owners = await hubspotService.getOwners(portal);
      console.log(`[HubSpot Owners] Retrieved ${owners.length} owners from ${portal.name}`);
      res.json(owners);
    } catch (error) {
      console.error("Error fetching HubSpot owners:", error);
      res.status(500).json({ error: "Failed to fetch HubSpot owners" });
    }
  });

  // Get HubSpot contact properties for merge fields
  app.get("/api/portals/:id/contact-properties", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const portal = await findPortalCrossOrg(req, req.params.id);
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      const properties = await hubspotService.getContactProperties(portal);
      res.json(properties);
    } catch (error) {
      console.error("Error fetching HubSpot contact properties:", error);
      res.status(500).json({ error: "Failed to fetch contact properties" });
    }
  });

  // Helper: find portal across all orgs for platform admins
  async function findPortalCrossOrg(req: any, portalId: string): Promise<any | null> {
    // Try current org first
    const portal = await storage.getPortal(portalId, req.orgContext!.organizationId);
    if (portal) return portal;
    
    // For platform admins, try other orgs
    if (req.orgContext!.role === 'platform_admin') {
      const authUserId = getUserId(req);
      const memberships = await storage.getUserMemberships(authUserId);
      for (const m of memberships) {
        if (m.organizationId && m.organizationId !== req.orgContext!.organizationId) {
          const crossPortal = await storage.getPortal(portalId, m.organizationId);
          if (crossPortal) return crossPortal;
        }
      }
    }
    return null;
  }

  // Get HubSpot contact lists for bulk SMS
  app.get("/api/portals/:id/hubspot-lists", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const portal = await findPortalCrossOrg(req, req.params.id);
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      const lists = await hubspotService.getContactLists(portal);
      res.json(lists);
    } catch (error) {
      console.error("Error fetching HubSpot lists:", error);
      res.status(500).json({ error: "Failed to fetch contact lists" });
    }
  });

  // Get contacts from a specific HubSpot list with full properties
  app.get("/api/portals/:id/hubspot-lists/:listId/contacts", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const portal = await findPortalCrossOrg(req, req.params.id);
      if (!portal) {
        console.log(`[ListContacts] Portal not found: ${req.params.id}`);
        return res.status(404).json({ error: "Portal not found" });
      }

      const { limit } = req.query;
      const contactLimit = limit ? parseInt(limit as string, 10) : 100;

      console.log(`[ListContacts] Fetching contacts from list ${req.params.listId} for portal ${portal.name}, limit=${contactLimit}`);

      // Use getListContactsWithProperties to get full contact details including phone, email, etc.
      const contacts = await hubspotService.getListContactsWithProperties(
        portal, 
        req.params.listId, 
        ['firstname', 'lastname', 'email', 'phone', 'mobilephone', 'company', 'hubspot_owner_id'],
        contactLimit
      );
      
      console.log(`[ListContacts] Retrieved ${contacts.length} contacts from list ${req.params.listId}`);
      res.json(contacts);
    } catch (error) {
      console.error("Error fetching list contacts:", error);
      res.status(500).json({ error: "Failed to fetch list contacts" });
    }
  });

  // Search HubSpot contacts (with team-based security for salespeople)
  // List recent contacts (no search query needed)
  app.get("/api/portals/:id/contacts", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      // For platform admins, allow access to portals from any of their organizations
      let portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      
      if (!portal && req.orgContext!.role === 'platform_admin') {
        // Try to find portal in any of user's organizations
        const authUserId = getUserId(req);
        const allMemberships = await storage.getUserMemberships(authUserId);
        const orgIds = [...new Set(allMemberships.map(m => m.organizationId).filter(Boolean))] as string[];
        
        for (const orgId of orgIds) {
          portal = await storage.getPortal(req.params.id, orgId);
          if (portal) break;
        }
      }
      
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      // Get allowed owner IDs based on user role and teams
      let allowedOwnerIds: string[] | undefined;
      
      if (req.orgContext!.role === 'salesperson') {
        const membershipId = req.orgContext!.membershipId;
        
        // Check if user is on an All Contacts team for this portal (with org scoping)
        const hasAllContactsAccess = await storage.userHasAllContactsAccess(
          req.params.id, 
          membershipId, 
          req.orgContext!.organizationId
        );
        
        if (!hasAllContactsAccess) {
          // Salespeople: filter by their owner ID + their team members' owner IDs
          const ownerIdsSet = new Set<string>();
          
          // Get user's own HubSpot owner ID for this portal
          const portalUsers = await storage.getPortalUsers(req.orgContext!.organizationId);
          const userPortalMapping = portalUsers.find(pu => 
            pu.membershipId === membershipId && pu.portalId === req.params.id
          );
          
          if (userPortalMapping?.hubspotOwnerId) {
            ownerIdsSet.add(userPortalMapping.hubspotOwnerId);
          }
          
          // Get team members' owner IDs
          const teams = await storage.getTeams(req.orgContext!.organizationId);
          for (const team of teams) {
            const members = await storage.getTeamMembers(team.id, req.orgContext!.organizationId);
            const isMember = members.some(m => m.membershipId === membershipId);
            
            if (isMember) {
              for (const member of members) {
                const memberPortalMapping = portalUsers.find(pu => 
                  pu.membershipId === member.membershipId && pu.portalId === req.params.id
                );
                if (memberPortalMapping?.hubspotOwnerId) {
                  ownerIdsSet.add(memberPortalMapping.hubspotOwnerId);
                }
              }
            }
          }
          
          allowedOwnerIds = Array.from(ownerIdsSet);
          
          if (allowedOwnerIds.length === 0) {
            return res.json([]);
          }
        }
        // If hasAllContactsAccess is true, allowedOwnerIds stays undefined (no filtering)
      }

      const contacts = await hubspotService.listRecentContacts(portal, 50, allowedOwnerIds);
      res.json(contacts);
    } catch (error) {
      console.error("Error listing contacts:", error);
      res.status(500).json({ error: "Failed to list contacts" });
    }
  });

  // Log call disposition to HubSpot
  app.post("/api/portals/:id/calls/log", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      const { contactId, phoneNumber, duration, outcome, notes } = req.body;
      
      if (!phoneNumber || !duration || !outcome) {
        return res.status(400).json({ error: "Missing required fields: phoneNumber, duration, outcome" });
      }

      const result = await hubspotService.logCallDisposition(portal, {
        contactId,
        phoneNumber,
        duration,
        outcome,
        notes
      });

      console.log(`Call logged to HubSpot: portal=${portal.name}, contact=${contactId}, outcome=${outcome}`);
      res.json({ success: true, callId: result.id });
    } catch (error: any) {
      console.error("Error logging call to HubSpot:", error);
      if (error.message?.includes('401') || error.message?.includes('Unauthorized')) {
        return res.status(401).json({ error: "Portal connection expired. Please reconnect in Portal Management." });
      }
      res.status(500).json({ error: "Failed to log call to HubSpot" });
    }
  });

  app.get("/api/portals/:id/contacts/search", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { q } = req.query;
      
      console.log(`[Contact Search] Request: q="${q}", portal=${req.params.id}, user=${req.orgContext!.authUserId}, role=${req.orgContext!.role}, membershipId=${req.orgContext!.membershipId}`);
      
      if (!q || typeof q !== 'string') {
        return res.status(400).json({ error: "Query parameter 'q' is required" });
      }

      // For platform admins, allow access to portals from any of their organizations
      let portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      
      if (!portal && req.orgContext!.role === 'platform_admin') {
        // Try to find portal in any of user's organizations
        const authUserId = getUserId(req);
        const allMemberships = await storage.getUserMemberships(authUserId);
        const orgIds = [...new Set(allMemberships.map(m => m.organizationId).filter(Boolean))] as string[];
        
        for (const orgId of orgIds) {
          portal = await storage.getPortal(req.params.id, orgId);
          if (portal) break;
        }
      }
      
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      // Get allowed owner IDs based on user role and teams
      let allowedOwnerIds: string[] | undefined;
      
      if (req.orgContext!.role === 'salesperson') {
        const membershipId = req.orgContext!.membershipId;
        
        // Check if user is on an All Contacts team for this portal (with org scoping)
        const hasAllContactsAccess = await storage.userHasAllContactsAccess(
          req.params.id, 
          membershipId, 
          req.orgContext!.organizationId
        );
        
        if (!hasAllContactsAccess) {
          // Salespeople: filter by their owner ID + their team members' owner IDs
          const ownerIdsSet = new Set<string>();
          
          // Get user's own HubSpot owner ID for this portal
          const portalUsers = await storage.getPortalUsers(req.orgContext!.organizationId);
          const userPortalMapping = portalUsers.find(pu => 
            pu.membershipId === membershipId && pu.portalId === req.params.id
          );
          
          if (userPortalMapping?.hubspotOwnerId) {
            ownerIdsSet.add(userPortalMapping.hubspotOwnerId);
            console.log(`[Contact Search] User has HubSpot owner ID: ${userPortalMapping.hubspotOwnerId}`);
          } else {
            console.log(`[Contact Search] User has no HubSpot owner mapping for this portal`);
          }
          
          // Get all teams this user belongs to for this portal
          const userTeams = await storage.getUserTeams(membershipId);
          const portalTeams = userTeams.filter(t => t.portalId === req.params.id);
          
          // Get all team member owner IDs
          for (const team of portalTeams) {
            const teamOwnerIds = await storage.getTeamMemberOwnerIds(
              team.id, 
              req.params.id, 
              req.orgContext!.organizationId
            );
            teamOwnerIds.forEach(id => ownerIdsSet.add(id));
          }
          
          allowedOwnerIds = Array.from(ownerIdsSet);
          console.log(`Salesperson ${req.orgContext!.authUserId} allowed owner IDs:`, allowedOwnerIds);
          
          // If no owner IDs found, return empty results (user has no access)
          if (allowedOwnerIds.length === 0) {
            console.log(`Salesperson has no CRM mapping or team access - returning empty results`);
            return res.json([]);
          }
        } else {
          console.log(`Salesperson ${req.orgContext!.authUserId} has All Contacts team access - no filtering`);
        }
      }
      // Admins and platform_admins: no filtering (see all contacts)
      
      const contacts = await hubspotService.searchContactsByText(portal, q, 100, allowedOwnerIds);
      console.log(`Contact search results: found ${contacts.length} contacts for query "${q}" (filtered=${!!allowedOwnerIds})`);
      res.json(contacts);
    } catch (error) {
      console.error("Error searching contacts:", error);
      res.status(500).json({ error: "Failed to search contacts" });
    }
  });

  // Cross-portal contact search - searches ALL portals across ALL user's organizations
  app.get("/api/contacts/search-all", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { q } = req.query;
      if (!q || typeof q !== 'string' || q.length < 2) {
        return res.status(400).json({ error: "Query parameter 'q' (min 2 chars) is required" });
      }

      const authUserId = getUserId(req);
      const userMemberships = await storage.getUserMemberships(authUserId);
      const isPlatformAdmin = userMemberships.some(m => m.role === 'platform_admin' && m.status === 'active');
      
      let allOrgs: any[];
      if (isPlatformAdmin) {
        allOrgs = await storage.getAllOrganizations();
      } else {
        const orgIds = [...new Set(userMemberships.map(m => m.organizationId).filter(Boolean))] as string[];
        allOrgs = orgIds.map(id => ({ id }));
      }
      
      const allResults: any[] = [];
      const seenContactKeys = new Set<string>();
      
      for (const org of allOrgs) {
        const orgPortals = await storage.getPortals(org.id);
        for (const portal of orgPortals) {
          if (!portal.accessToken) continue;
          
          try {
            let allowedOwnerIds: string[] | undefined;
            
            if (req.orgContext!.role === 'salesperson') {
              const membership = userMemberships.find(m => m.organizationId === org.id && m.status === 'active');
              if (!membership) continue;
              
              const hasAllAccess = await storage.userHasAllContactsAccess(portal.id, membership.id, org.id);
              if (!hasAllAccess) {
                const ownerIdsSet = new Set<string>();
                const portalUsers = await storage.getPortalUsers(org.id);
                const userMapping = portalUsers.find(pu => pu.membershipId === membership.id && pu.portalId === portal.id);
                if (userMapping?.hubspotOwnerId) ownerIdsSet.add(userMapping.hubspotOwnerId);
                
                const userTeams = await storage.getUserTeams(membership.id);
                const portalTeams = userTeams.filter(t => t.portalId === portal.id);
                for (const team of portalTeams) {
                  const teamOwnerIds = await storage.getTeamMemberOwnerIds(team.id, portal.id, org.id);
                  teamOwnerIds.forEach(id => ownerIdsSet.add(id));
                }
                
                allowedOwnerIds = Array.from(ownerIdsSet);
                if (allowedOwnerIds.length === 0) continue;
              }
            }
            
            const contacts = await hubspotService.searchContactsByText(portal, q, 50, allowedOwnerIds);
            
            for (const contact of contacts) {
              const phone = contact.properties?.phone || contact.properties?.mobilephone || '';
              const key = `${portal.id}:${contact.id}`;
              if (!seenContactKeys.has(key)) {
                seenContactKeys.add(key);
                allResults.push({
                  ...contact,
                  portalId: portal.id,
                  portalName: portal.name,
                  hubspotPortalId: portal.hubspotPortalId,
                });
              }
            }
          } catch (err: any) {
            console.error(`[Cross-Portal Search] Error searching portal ${portal.name}:`, err.message);
          }
        }
      }
      
      console.log(`[Cross-Portal Search] Found ${allResults.length} total results for "${q}" across ${allOrgs.length} orgs`);
      res.json(allResults);
    } catch (error) {
      console.error("Error in cross-portal search:", error);
      res.status(500).json({ error: "Failed to search contacts" });
    }
  });

  // Get contact by phone number (for screen pop on incoming calls)
  app.get("/api/portals/:id/contacts/by-phone/:phoneNumber", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      if (!portal) {
        console.log(`[Contact Lookup] Portal not found: ${req.params.id}`);
        return res.status(404).json({ error: "Portal not found" });
      }

      const phoneNumber = req.params.phoneNumber;
      console.log(`[Contact Lookup] Looking up contact for phone: ${phoneNumber} in portal: ${portal.name}`);

      // Security: Verify the phone number is associated with this organization's Twilio numbers
      // OR allow lookup for any authenticated user making/receiving calls
      const numbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
      
      // Check if this phone number is assigned to the organization (it's one of our Twilio numbers)
      const isOrgNumber = numbers.some((n: any) => n.phoneNumber === phoneNumber);
      
      if (!isOrgNumber) {
        // For non-org numbers (caller's number), allow lookup if:
        // 1. There's a recent call event with this number, OR
        // 2. User has admin/platform_admin role (more permissive for troubleshooting)
        const userRole = req.orgContext?.role;
        const isAdmin = userRole === 'admin' || userRole === 'platform_admin';
        
        if (!isAdmin) {
          const callEvents = await storage.getCallEvents(req.orgContext!.organizationId);
          const recentCall = callEvents?.find((event: any) => {
            const eventTime = new Date(event.createdAt).getTime();
            const tenMinutesAgo = Date.now() - (10 * 60 * 1000); // Extended to 10 minutes
            
            return (
              (event.fromNumber === phoneNumber || event.toNumber === phoneNumber) &&
              eventTime > tenMinutesAgo
            );
          });
          
          if (!recentCall) {
            console.log(`[Contact Lookup] No recent call found for ${phoneNumber}, checking if active call exists`);
            // Still allow - the call event might not be created yet (race condition)
            // The softphone already validated the user is receiving the call
          }
        }
      }

      const contact = await hubspotService.searchContactByPhone(portal, phoneNumber);
      if (!contact) {
        console.log(`[Contact Lookup] No contact found for phone: ${phoneNumber}`);
        return res.status(404).json({ error: "Contact not found" });
      }

      console.log(`[Contact Lookup] Found contact: ${contact.properties?.firstname} ${contact.properties?.lastname}`);
      res.json(contact);
    } catch (error) {
      console.error("Error fetching contact by phone:", error);
      res.status(500).json({ error: "Failed to fetch contact" });
    }
  });

  // ===== VOICEMAIL SETTINGS =====

  // Get voicemail settings for a portal (with optional team override)
  app.get("/api/portals/:portalId/voicemail-settings", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { portalId } = req.params;
      const { teamId } = req.query;

      // Verify portal exists and user has access
      const portal = await storage.getPortal(portalId, req.orgContext!.organizationId);
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      const settings = await storage.getVoicemailSettings(portalId, teamId as string | undefined);
      
      if (!settings) {
        // Return default settings if none exist
        return res.json({
          portalId,
          teamId: teamId || null,
          voicemailEnabled: true,
          queueTimeoutSeconds: 30,
          greetingTtsText: 'Please leave a message after the beep. Press any key when finished.',
          greetingVoice: 'Polly.Joanna',
          maxRecordingSeconds: 180,
          emailNotificationsEnabled: false,
          notificationRecipientEmails: [],
          transcriptionEnabled: false,
        });
      }

      res.json(settings);
    } catch (error) {
      console.error("Error fetching voicemail settings:", error);
      res.status(500).json({ error: "Failed to fetch voicemail settings" });
    }
  });

  // Update voicemail settings for a portal (with optional team override)
  app.put("/api/portals/:portalId/voicemail-settings", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { portalId } = req.params;
      const { 
        teamId,
        voicemailEnabled,
        queueTimeoutSeconds,
        greetingTtsText,
        greetingVoice,
        maxRecordingSeconds,
        emailNotificationsEnabled,
        notificationRecipientEmails,
        transcriptionEnabled,
      } = req.body;

      // Verify portal exists and user has access
      const portal = await storage.getPortal(portalId, req.orgContext!.organizationId);
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      // Validate queue timeout
      if (queueTimeoutSeconds !== undefined && (queueTimeoutSeconds < 10 || queueTimeoutSeconds > 120)) {
        return res.status(400).json({ error: "Queue timeout must be between 10 and 120 seconds" });
      }

      // Validate max recording seconds
      if (maxRecordingSeconds !== undefined && (maxRecordingSeconds < 30 || maxRecordingSeconds > 600)) {
        return res.status(400).json({ error: "Max recording must be between 30 and 600 seconds" });
      }

      // Validate email list if notifications are enabled
      if (emailNotificationsEnabled && (!notificationRecipientEmails || notificationRecipientEmails.length === 0)) {
        return res.status(400).json({ error: "At least one email address is required when notifications are enabled" });
      }

      const settings = await storage.upsertVoicemailSettings({
        portalId,
        teamId: teamId || null,
        voicemailEnabled: voicemailEnabled ?? true,
        queueTimeoutSeconds: queueTimeoutSeconds ?? 30,
        greetingTtsText: greetingTtsText || 'Please leave a message after the beep. Press any key when finished.',
        greetingVoice: greetingVoice || 'Polly.Joanna',
        maxRecordingSeconds: maxRecordingSeconds ?? 180,
        emailNotificationsEnabled: emailNotificationsEnabled ?? false,
        notificationRecipientEmails: notificationRecipientEmails || [],
        transcriptionEnabled: transcriptionEnabled ?? false,
      });

      res.json(settings);
    } catch (error) {
      console.error("Error updating voicemail settings:", error);
      res.status(500).json({ error: "Failed to update voicemail settings" });
    }
  });

  // OAuth state cache with HMAC validation (10 minute expiry)
  const oauthStates = new Map<string, { portalId: string; timestamp: number; }>();

  // HubSpot OAuth Connect
  app.get("/api/portals/:id/hubspot/connect", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const portal = await storage.getPortal(req.params.id, req.orgContext!.organizationId);
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      const { hubspotAuthService } = await import('./hubspot-auth-service');
      const redirectUri = `${req.protocol}://${req.get('host')}/auth/hubspot/callback`;
      
      const stateToken = crypto.randomBytes(32).toString('hex');
      const payload = `${portal.id}|${Date.now()}`;
      const hmac = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
      const state = `${stateToken}.${hmac}`;
      
      oauthStates.set(stateToken, { portalId: portal.id, timestamp: Date.now() });
      
      const authUrl = hubspotAuthService.getAuthorizationUrl(portal, redirectUri, state);
      res.json({ authUrl });
    } catch (error) {
      console.error("Error creating HubSpot auth URL:", error);
      res.status(500).json({ error: "Failed to create authorization URL" });
    }
  });

  // HubSpot OAuth Callback
  app.get("/auth/hubspot/callback", async (req, res) => {
    try {
      const { code, state } = req.query;

      if (!code || typeof code !== 'string') {
        return res.status(400).send("Missing authorization code");
      }

      if (!state || typeof state !== 'string') {
        return res.status(400).send("Missing state parameter");
      }

      const [stateToken, hmac] = state.split('.');
      if (!stateToken || !hmac) {
        return res.status(400).send("Invalid state format");
      }

      const stateData = oauthStates.get(stateToken);
      if (!stateData) {
        return res.status(400).send("Invalid or expired state");
      }

      const age = Date.now() - stateData.timestamp;
      if (age > 10 * 60 * 1000) {
        oauthStates.delete(stateToken);
        return res.status(400).send("State expired");
      }

      const payload = `${stateData.portalId}|${stateData.timestamp}`;
      const expectedHmac = crypto.createHmac('sha256', HMAC_SECRET).update(payload).digest('hex');
      if (hmac !== expectedHmac) {
        return res.status(400).send("Invalid state signature");
      }

      oauthStates.delete(stateToken);

      const portals = await storage.getPortals("ALL");
      const portal = portals.find(p => p.id === stateData.portalId);
      if (!portal) {
        return res.status(404).send("Portal not found");
      }

      const { hubspotAuthService } = await import('./hubspot-auth-service');
      const redirectUri = `${req.protocol}://${req.get('host')}/auth/hubspot/callback`;
      
      await hubspotAuthService.exchangeCodeForTokens(code, redirectUri, portal);

      res.send(`
        <html>
          <body>
            <h1>✓ HubSpot Connected Successfully!</h1>
            <p>Portal "${portal.name}" is now connected to HubSpot.</p>
            <p>You can close this window and return to the application.</p>
            <script>
              setTimeout(() => window.close(), 2000);
            </script>
          </body>
        </html>
      `);
    } catch (error) {
      console.error("Error in HubSpot OAuth callback:", error);
      res.status(500).send("Failed to complete HubSpot authorization");
    }
  });

  // ===== USERS =====
  // Returns organization memberships with user info (used by Teams page for adding members)
  app.get("/api/users", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const members = await storage.getOrganizationMembers(req.orgContext!.organizationId);
      // Transform to match the Membership interface expected by Teams page
      const memberships = members.map(m => ({
        id: m.id,
        organizationId: m.organizationId,
        authUserId: m.authUserId,
        role: m.role,
        user: {
          id: m.authUserId,
          email: m.email,
          firstName: m.name?.split(' ')[0] || null,
          lastName: m.name?.split(' ').slice(1).join(' ') || null,
        }
      }));
      res.json(memberships);
    } catch (error) {
      console.error("Error fetching users:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  app.post("/api/users", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { email, name, role } = req.body;
      
      if (!email || !name) {
        return res.status(400).json({ error: "Email and name are required" });
      }
      
      // Parse name into first/last
      const nameParts = name.trim().split(' ');
      const firstName = nameParts[0] || '';
      const lastName = nameParts.slice(1).join(' ') || '';
      
      // Import auth service dynamically to avoid circular deps
      const { authService } = await import('./auth-service');
      
      // Create user in auth system with proper membership
      const { user, resetToken } = await authService.inviteUser({
        email,
        firstName,
        lastName,
        organizationId: req.orgContext!.organizationId,
        role: role === 'admin' ? 'admin' : 'salesperson',
      });
      
      // Send invite email if it's a new user (has reset token)
      if (resetToken) {
        const { emailService } = await import('./email-service');
        const baseUrl = process.env.BASE_URL || `https://${process.env.REPL_SLUG}.${process.env.REPL_OWNER}.repl.co`;
        await emailService.sendPasswordResetEmail(email, resetToken, baseUrl);
        console.log(`[User Invite] Sent password setup email to ${email}`);
      }
      
      res.status(201).json({
        id: user.id,
        email: user.email,
        name: `${user.firstName || ''} ${user.lastName || ''}`.trim(),
        role: role || 'salesperson',
        message: resetToken ? 'User created and invite email sent' : 'User added to organization'
      });
    } catch (error: any) {
      console.error("Error creating user:", error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: error.message || "Failed to create user" });
    }
  });

  app.patch("/api/users/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertUserSchema.partial().parse(req.body);
      const user = await storage.updateUser(req.params.id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      res.json(user);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to update user" });
    }
  });

  app.delete("/api/users/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const membershipId = req.params.id;
      const organizationId = req.orgContext!.organizationId;
      
      // The :id is a membership ID from the new auth system
      // First delete portal user mappings (foreign key constraint)
      await storage.deletePortalUsersByMembership(membershipId, organizationId);
      
      // Then delete the organization membership
      await storage.deleteOrganizationMembership(membershipId, organizationId);
      
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting user:", error);
      res.status(500).json({ error: "Failed to delete user" });
    }
  });

  // User-specific portal mappings
  app.post("/api/users/:userId/portal-mappings", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { portalId, hubspotOwnerId, hubspotOwnerName } = req.body;
      const userIdOrMembershipId = req.params.userId;
      
      // Get the portal to find which organization it belongs to
      let portal;
      if (req.orgContext!.role === 'platform_admin') {
        const allPortals = await storage.getAllPortals();
        portal = allPortals.find(p => p.id === portalId);
      } else {
        portal = await storage.getPortal(portalId, req.orgContext!.organizationId);
      }
      
      if (!portal) {
        return res.status(404).json({ error: "Portal not found" });
      }

      // The userId might be either an auth user ID or a membership ID
      // Try membership ID first (from getOrganizationMembers), then fall back to auth user ID
      let membership = await storage.getMembershipById(userIdOrMembershipId);
      
      // If not found as membership ID, try looking up by auth user ID
      if (!membership) {
        membership = await storage.getUserMembershipByOrg(userIdOrMembershipId, portal.organizationId);
      }
      
      if (!membership) {
        return res.status(404).json({ error: "User is not a member of the portal's organization" });
      }
      
      // Verify the membership belongs to the portal's organization
      if (membership.organizationId !== portal.organizationId) {
        return res.status(400).json({ error: "User membership does not match portal organization" });
      }

      // Create the portal mapping using membershipId
      const mapping = await storage.createPortalUser({
        membershipId: membership.id,
        portalId,
        hubspotOwnerId,
        hubspotOwnerName,
        organizationId: portal.organizationId
      });
      res.status(201).json(mapping);
    } catch (error) {
      console.error("Error creating portal mapping:", error);
      res.status(500).json({ error: "Failed to create mapping" });
    }
  });

  app.delete("/api/users/:userId/portal-mappings/:mappingId", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      await storage.deletePortalUser(req.params.mappingId, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting portal mapping:", error);
      res.status(500).json({ error: "Failed to delete mapping" });
    }
  });

  // ===== PORTAL USER MAPPINGS =====
  app.get("/api/portal-users", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const mappings = await storage.getPortalUsers(req.orgContext!.organizationId);
      res.json(mappings);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch mappings" });
    }
  });

  // Users mapped to one portal (used by Queue & Voicemail settings)
  app.get("/api/portals/:id/users", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const mappings = await storage.getPortalUsers(req.orgContext!.organizationId);
      res.json(mappings.filter(m => m.portalId === req.params.id));
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch portal users" });
    }
  });

  app.post("/api/portal-users", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertPortalUserSchema.parse(req.body);
      const mapping = await storage.createPortalUser({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.status(201).json(mapping);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error("Error creating portal mapping:", error);
      res.status(500).json({ error: "Failed to create mapping" });
    }
  });

  app.patch("/api/portal-users/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertPortalUserSchema.partial().parse(req.body);
      const mapping = await storage.updatePortalUser(req.params.id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      if (!mapping) {
        return res.status(404).json({ error: "Mapping not found" });
      }
      res.json(mapping);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to update mapping" });
    }
  });

  app.delete("/api/portal-users/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      await storage.deletePortalUser(req.params.id, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete mapping" });
    }
  });

  // ===== USER FORWARDING SETTINGS =====
  // Get current user's forwarding number
  app.get("/api/me/forwarding", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { authUserId, organizationId } = req.orgContext!;
      const forwardingSettings = await storage.getUserForwardingSettings(authUserId, organizationId);
      res.json({ 
        forwardingPhoneNumber: forwardingSettings?.forwardingPhoneNumber || null,
        forwardingAlertsEnabled: forwardingSettings?.forwardingAlertsEnabled ?? true,
        cellOnlyMode: forwardingSettings?.cellOnlyMode ?? false
      });
    } catch (error) {
      console.error("Error fetching forwarding settings:", error);
      res.status(500).json({ error: "Failed to fetch forwarding settings" });
    }
  });

  // Update current user's forwarding settings (number and alerts toggle)
  app.patch("/api/me/forwarding", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { forwardingPhoneNumber, forwardingAlertsEnabled, cellOnlyMode } = req.body;
      const { authUserId, organizationId } = req.orgContext!;
      
      let normalizedNumber = null;
      if (forwardingPhoneNumber) {
        // Normalize phone number to E.164 format
        const cleaned = forwardingPhoneNumber.replace(/[^\d+]/g, '');
        
        // Validate E.164 format (+ followed by 1-15 digits)
        if (!cleaned.match(/^\+?[1-9]\d{1,14}$/)) {
          return res.status(400).json({ error: "Invalid phone number format. Use E.164 format (e.g., +15551234567)" });
        }
        
        // Normalize to E.164 with proper formatting
        if (cleaned.startsWith('+')) {
          // Already has country code, keep as-is
          normalizedNumber = cleaned;
        } else if (cleaned.length === 10) {
          // 10 digits with no country code - assume US/Canada (+1)
          normalizedNumber = `+1${cleaned}`;
        } else if (cleaned.length === 11 && cleaned.startsWith('1')) {
          // 11 digits starting with 1 - US/Canada number with country code
          normalizedNumber = `+${cleaned}`;
        } else {
          // Other lengths - add + if missing
          normalizedNumber = `+${cleaned}`;
        }
      }

      await storage.updateUserForwardingSettings(authUserId, organizationId, {
        forwardingPhoneNumber: normalizedNumber,
        forwardingAlertsEnabled: forwardingAlertsEnabled,
        cellOnlyMode: cellOnlyMode
      });
      res.json({ 
        success: true, 
        forwardingPhoneNumber: normalizedNumber,
        forwardingAlertsEnabled: forwardingAlertsEnabled ?? true,
        cellOnlyMode: cellOnlyMode ?? false
      });
    } catch (error) {
      console.error("Error updating forwarding settings:", error);
      res.status(500).json({ error: "Failed to update forwarding settings" });
    }
  });

  // Admin: Get any user's forwarding number
  app.get("/api/users/:userId/forwarding", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { userId } = req.params;
      const { organizationId } = req.orgContext!;
      const forwardingNumber = await storage.getUserForwardingNumber(userId, organizationId);
      res.json({ forwardingPhoneNumber: forwardingNumber });
    } catch (error) {
      console.error("Error fetching user forwarding number:", error);
      res.status(500).json({ error: "Failed to fetch forwarding number" });
    }
  });

  // Admin: Update any user's forwarding number
  app.patch("/api/users/:userId/forwarding", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { userId } = req.params;
      const { forwardingPhoneNumber } = req.body;
      const { organizationId } = req.orgContext!;
      
      let normalizedNumber = null;
      if (forwardingPhoneNumber) {
        // Normalize phone number to E.164 format
        const cleaned = forwardingPhoneNumber.replace(/[^\d+]/g, '');
        
        // Validate E.164 format (+ followed by 1-15 digits)
        if (!cleaned.match(/^\+?[1-9]\d{1,14}$/)) {
          return res.status(400).json({ error: "Invalid phone number format. Use E.164 format (e.g., +15551234567)" });
        }
        
        // Normalize to E.164 with proper formatting
        if (cleaned.startsWith('+')) {
          normalizedNumber = cleaned;
        } else if (cleaned.length === 10) {
          normalizedNumber = `+1${cleaned}`;
        } else if (cleaned.length === 11 && cleaned.startsWith('1')) {
          normalizedNumber = `+${cleaned}`;
        } else {
          normalizedNumber = `+${cleaned}`;
        }
      }

      await storage.updateUserForwardingNumber(userId, organizationId, normalizedNumber);
      res.json({ success: true, forwardingPhoneNumber: normalizedNumber });
    } catch (error) {
      console.error("Error updating user forwarding number:", error);
      res.status(500).json({ error: "Failed to update forwarding number" });
    }
  });

  // ===== SMS FORWARDING SETTINGS =====
  // Get current user's SMS forwarding settings
  app.get("/api/me/sms-forwarding", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { membershipId } = req.orgContext!;
      const settings = await storage.getSmsForwardingSettings(membershipId);
      res.json(settings);
    } catch (error) {
      console.error("Error fetching SMS forwarding settings:", error);
      res.status(500).json({ error: "Failed to fetch SMS forwarding settings" });
    }
  });

  // Update current user's SMS forwarding settings
  app.patch("/api/me/sms-forwarding", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { enabled, number } = req.body;
      const { membershipId } = req.orgContext!;
      
      // If enabling SMS forwarding, a valid phone number is required
      if (enabled && !number) {
        return res.status(400).json({ error: "A phone number is required when enabling SMS forwarding" });
      }
      
      let normalizedNumber = null;
      if (number) {
        const cleaned = number.replace(/[^\d+]/g, '');
        
        if (!cleaned.match(/^\+?[1-9]\d{1,14}$/)) {
          return res.status(400).json({ error: "Invalid phone number format. Use E.164 format (e.g., +15551234567)" });
        }
        
        if (cleaned.startsWith('+')) {
          normalizedNumber = cleaned;
        } else if (cleaned.length === 10) {
          normalizedNumber = `+1${cleaned}`;
        } else if (cleaned.length === 11 && cleaned.startsWith('1')) {
          normalizedNumber = `+${cleaned}`;
        } else {
          normalizedNumber = `+${cleaned}`;
        }
      }

      await storage.updateSmsForwardingSettings(membershipId, !!enabled, normalizedNumber);
      res.json({ success: true, enabled: !!enabled, number: normalizedNumber });
    } catch (error) {
      console.error("Error updating SMS forwarding settings:", error);
      res.status(500).json({ error: "Failed to update SMS forwarding settings" });
    }
  });

  // Admin: Get any user's SMS forwarding settings
  app.get("/api/users/:userId/sms-forwarding", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { userId } = req.params;
      const { organizationId } = req.orgContext!;
      
      // Get the membership for this user in this org
      const membership = await storage.getMembershipByUserAndOrg(userId, organizationId);
      if (!membership) {
        return res.status(404).json({ error: "User not found in this organization" });
      }
      
      const settings = await storage.getSmsForwardingSettings(membership.id);
      res.json(settings);
    } catch (error) {
      console.error("Error fetching user SMS forwarding settings:", error);
      res.status(500).json({ error: "Failed to fetch SMS forwarding settings" });
    }
  });

  // Admin: Update any user's SMS forwarding settings
  app.patch("/api/users/:userId/sms-forwarding", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { userId } = req.params;
      const { enabled, number } = req.body;
      const { organizationId } = req.orgContext!;
      
      // Get the membership for this user in this org
      const membership = await storage.getMembershipByUserAndOrg(userId, organizationId);
      if (!membership) {
        return res.status(404).json({ error: "User not found in this organization" });
      }
      
      if (enabled && !number) {
        return res.status(400).json({ error: "A phone number is required when enabling SMS forwarding" });
      }
      
      let normalizedNumber = null;
      if (number) {
        const cleaned = number.replace(/[^\d+]/g, '');
        
        if (!cleaned.match(/^\+?[1-9]\d{1,14}$/)) {
          return res.status(400).json({ error: "Invalid phone number format. Use E.164 format (e.g., +15551234567)" });
        }
        
        if (cleaned.startsWith('+')) {
          normalizedNumber = cleaned;
        } else if (cleaned.length === 10) {
          normalizedNumber = `+1${cleaned}`;
        } else if (cleaned.length === 11 && cleaned.startsWith('1')) {
          normalizedNumber = `+${cleaned}`;
        } else {
          normalizedNumber = `+${cleaned}`;
        }
      }

      await storage.updateSmsForwardingSettings(membership.id, !!enabled, normalizedNumber);
      res.json({ success: true, enabled: !!enabled, number: normalizedNumber });
    } catch (error) {
      console.error("Error updating user SMS forwarding settings:", error);
      res.status(500).json({ error: "Failed to update SMS forwarding settings" });
    }
  });

  // ===== PUSH NOTIFICATIONS =====
  // Get VAPID public key for push subscription
  app.get("/api/push/vapid-public-key", requireAuth, async (req, res) => {
    const publicKey = pushService.getPublicKey();
    if (!publicKey) {
      return res.status(503).json({ error: "Push notifications not configured" });
    }
    res.json({ publicKey });
  });

  // Subscribe to push notifications
  app.post("/api/push/subscribe", requireAuth, async (req, res) => {
    try {
      const userId = getUserId(req);
      if (!userId) {
        return res.status(401).json({ error: "Not authenticated" });
      }

      const { subscription } = req.body;
      if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
        return res.status(400).json({ error: "Invalid subscription data" });
      }

      const userAgent = req.headers['user-agent'] || undefined;
      await pushService.subscribe(userId, subscription, userAgent);
      res.json({ success: true });
    } catch (error) {
      console.error("Error subscribing to push:", error);
      res.status(500).json({ error: "Failed to subscribe" });
    }
  });

  // Unsubscribe from push notifications
  app.post("/api/push/unsubscribe", requireAuth, async (req, res) => {
    try {
      const { endpoint } = req.body;
      if (!endpoint) {
        return res.status(400).json({ error: "Endpoint required" });
      }

      await pushService.unsubscribe(endpoint);
      res.json({ success: true });
    } catch (error) {
      console.error("Error unsubscribing from push:", error);
      res.status(500).json({ error: "Failed to unsubscribe" });
    }
  });

  // ===== TEAMS =====
  app.get("/api/teams", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { portalId } = req.query;
      const teams = await storage.getTeams(
        req.orgContext!.organizationId, 
        portalId as string | undefined
      );
      res.json(teams);
    } catch (error) {
      console.error('Error fetching teams:', error);
      res.status(500).json({ error: "Failed to fetch teams" });
    }
  });

  app.get("/api/teams/:id", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const team = await storage.getTeam(req.params.id, req.orgContext!.organizationId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }
      res.json(team);
    } catch (error) {
      console.error('Error fetching team:', error);
      res.status(500).json({ error: "Failed to fetch team" });
    }
  });

  app.post("/api/teams", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertTeamSchema.parse(req.body);
      
      // Verify the portal belongs to the user's organization
      const portal = await storage.getPortal(data.portalId, req.orgContext!.organizationId);
      if (!portal) {
        return res.status(403).json({ error: "Portal not found or access denied" });
      }
      
      const team = await storage.createTeam({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.status(201).json(team);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error creating team:', error);
      res.status(500).json({ error: "Failed to create team" });
    }
  });

  app.patch("/api/teams/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertTeamSchema.partial().parse(req.body);
      const team = await storage.updateTeam(req.params.id, req.orgContext!.organizationId, data);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }
      res.json(team);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error updating team:', error);
      res.status(500).json({ error: "Failed to update team" });
    }
  });

  app.delete("/api/teams/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      await storage.deleteTeam(req.params.id, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      console.error('Error deleting team:', error);
      res.status(500).json({ error: "Failed to delete team" });
    }
  });

  // Team Memberships
  app.get("/api/teams/:id/members", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      // Verify team belongs to user's organization
      const team = await storage.getTeam(req.params.id, req.orgContext!.organizationId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }
      
      const members = await storage.getTeamMembers(req.params.id, req.orgContext!.organizationId);
      res.json(members);
    } catch (error) {
      console.error('Error fetching team members:', error);
      res.status(500).json({ error: "Failed to fetch team members" });
    }
  });

  app.post("/api/teams/:id/members", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { membershipId } = z.object({ membershipId: z.string().uuid() }).parse(req.body);
      
      // Verify team exists and belongs to user's organization
      const team = await storage.getTeam(req.params.id, req.orgContext!.organizationId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }
      
      // Verify the membership has CRM mapping for this portal
      const portalUsers = await storage.getPortalUsers(req.orgContext!.organizationId);
      const hasCrmMapping = portalUsers.some(pu => 
        pu.membershipId === membershipId && pu.portalId === team.portalId
      );
      
      if (!hasCrmMapping) {
        return res.status(400).json({ 
          error: "User must have a CRM mapping for this portal before being added to the team" 
        });
      }
      
      // Check if user is already a member of this team
      const existingMembers = await storage.getTeamMembers(req.params.id, req.orgContext!.organizationId);
      const alreadyMember = existingMembers.some(m => m.membershipId === membershipId);
      if (alreadyMember) {
        return res.status(400).json({ 
          error: "User is already a member of this team" 
        });
      }
      
      const membership = await storage.addTeamMember({
        membershipId,
        teamId: req.params.id
      });
      res.status(201).json(membership);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error adding team member:', error);
      res.status(500).json({ error: "Failed to add team member" });
    }
  });

  app.delete("/api/teams/:teamId/members/:membershipId", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      // Verify team belongs to user's organization
      const team = await storage.getTeam(req.params.teamId, req.orgContext!.organizationId);
      if (!team) {
        return res.status(404).json({ error: "Team not found" });
      }
      
      await storage.removeTeamMember(req.params.membershipId, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      console.error('Error removing team member:', error);
      res.status(500).json({ error: "Failed to remove team member" });
    }
  });

  // ===== NUMBER ASSIGNMENTS =====
  app.get("/api/numbers", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const allNumbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
      
      if (req.orgContext!.role === 'salesperson') {
        const userNumbers = allNumbers.filter((n: any) => 
          n.membershipId === req.orgContext!.membershipId || n.isTeamNumber
        );
        return res.json(userNumbers);
      }
      
      res.json(allNumbers);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch numbers" });
    }
  });

  // Get numbers from ALL organizations (for platform admins doing cross-org bulk SMS)
  app.get("/api/numbers/all", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      if (req.orgContext!.role !== 'platform_admin') {
        const allNumbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
        return res.json(allNumbers);
      }
      
      const authUserId = getUserId(req);
      const memberships = await storage.getUserMemberships(authUserId);
      const orgIds = [...new Set(memberships.map(m => m.organizationId).filter(Boolean))] as string[];
      
      const allNumbers: any[] = [];
      for (const orgId of orgIds) {
        const orgNumbers = await storage.getNumberAssignments(orgId);
        allNumbers.push(...orgNumbers);
      }
      
      // Deduplicate by phone number
      const seen = new Set<string>();
      const unique = allNumbers.filter((n: any) => {
        if (seen.has(n.phoneNumber)) return false;
        seen.add(n.phoneNumber);
        return true;
      });
      
      res.json(unique);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch numbers" });
    }
  });

  app.post("/api/numbers", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertNumberAssignmentSchema.parse(req.body);
      const assignment = await storage.createNumberAssignment({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.status(201).json(assignment);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create number assignment" });
    }
  });

  app.patch("/api/numbers/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertNumberAssignmentSchema.partial().parse(req.body);
      const assignment = await storage.updateNumberAssignment(req.params.id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      if (!assignment) {
        return res.status(404).json({ error: "Number assignment not found" });
      }
      res.json(assignment);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to update number assignment" });
    }
  });

  app.delete("/api/numbers/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const orgId = req.orgContext!.organizationId;
      const before = await storage.getNumberAssignments(orgId);
      const target = before.find((a: any) => a.id === req.params.id);
      await storage.deleteNumberAssignment(req.params.id, orgId);
      // Last assignment of a number in the org's own subaccount: cancel it in
      // Twilio so it stops costing money. Shared parent-account numbers are kept.
      if (target && !before.some((a: any) => a.id !== target.id && a.phoneNumber === target.phoneNumber)) {
        try {
          await twilioService.releasePhoneNumberByOrgId(orgId, target.phoneNumber);
        } catch (err) {
          console.error('[Numbers] Twilio release failed for', target.phoneNumber, err);
        }
      }
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete number assignment" });
    }
  });

  // ===== CHOOSE / CHANGE YOUR OWN NUMBER =====
  // Any member can pick their own number (plans include one local number per
  // user). Buys it in the org's account, assigns it to the caller, and when
  // replacing, releases the old one.
  app.post("/api/numbers/claim", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const orgId = req.orgContext!.organizationId;
      const membershipId = String(req.orgContext!.membershipId);
      const isAdmin = req.orgContext!.role === 'admin' || req.orgContext!.role === 'platform_admin';
      const phoneNumber = typeof req.body?.phoneNumber === 'string' ? req.body.phoneNumber.trim() : '';
      const replaceId = typeof req.body?.replaceAssignmentId === 'string' ? req.body.replaceAssignmentId : null;
      if (!/^\+1\d{10}$/.test(phoneNumber)) return res.status(400).json({ error: "Choose a US phone number" });

      const orgNumbers = await storage.getNumberAssignments(orgId);
      const mine = orgNumbers.filter((a: any) => a.membershipId === membershipId && !a.isTeamNumber);
      const toReplace = replaceId ? orgNumbers.find((a: any) => a.id === replaceId) : null;
      if (replaceId && !toReplace) return res.status(404).json({ error: "Number not found" });
      if (toReplace && !isAdmin && toReplace.membershipId !== membershipId) {
        return res.status(403).json({ error: "You can only change your own number" });
      }
      if (!toReplace && mine.length > 0 && !isAdmin) {
        return res.status(400).json({ error: "You already have a number. Use Change number instead." });
      }

      await twilioService.purchasePhoneNumberByOrgId(orgId, phoneNumber);

      const portals = await storage.getPortals(orgId);
      const brands: string[] = toReplace
        ? orgNumbers.filter((a: any) => a.phoneNumber === toReplace.phoneNumber).map((a: any) => a.brand)
        : [portals[0]?.name || 'default'];
      const owner = toReplace ? toReplace.membershipId : membershipId;
      const isTeam = toReplace ? toReplace.isTeamNumber : false;
      const created = [];
      for (const brand of brands) {
        created.push(await storage.createNumberAssignment({
          organizationId: orgId, phoneNumber, brand, membershipId: owner, isTeamNumber: isTeam,
        }));
      }

      if (toReplace) {
        for (const a of orgNumbers.filter((a: any) => a.phoneNumber === toReplace.phoneNumber)) {
          await storage.deleteNumberAssignment(a.id, orgId);
        }
        try {
          await twilioService.releasePhoneNumberByOrgId(orgId, toReplace.phoneNumber);
        } catch (err) {
          console.error('[Numbers] Twilio release failed for', toReplace.phoneNumber, err);
        }
      }
      res.status(201).json({ phoneNumber, assignments: created });
    } catch (error: any) {
      console.error('[Numbers] Claim failed:', error?.message || error);
      res.status(500).json({ error: error?.message?.includes('phone account') ? error.message : "Could not get that number. It may have just been taken; try another." });
    }
  });

  // ===== TWILIO PHONE NUMBERS =====
  app.get("/api/twilio/numbers", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const currentOrgId = req.orgContext!.organizationId;

      // Use the org's own Twilio account if it has one; master account otherwise.
      const numbers = await twilioService.getIncomingPhoneNumbersByOrgId(currentOrgId);

      // For master-account orgs: hide numbers already assigned to a different org
      // so they can't accidentally poach another org's numbers.
      // For dedicated-account orgs (e.g. AIPP): all numbers belong to them anyway,
      // so the filter is a no-op (nothing will be assigned to another org).
      const allAssignments = await storage.getAllNumberAssignments();
      const assignedElsewhere = new Set(
        allAssignments
          .filter((a: any) => a.organizationId && a.organizationId !== currentOrgId)
          .map((a: any) => a.phoneNumber)
      );

      const filtered = numbers.filter((n: any) => !assignedElsewhere.has(n.phoneNumber));
      res.json(filtered);
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[Twilio Numbers] Error fetching for org', req.orgContext!.organizationId, ':', msg);
      res.status(500).json({ error: "Failed to fetch Twilio phone numbers", detail: msg });
    }
  });

  app.get("/api/twilio/search", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { areaCode, country } = req.query;
      const currentOrgId = req.orgContext!.organizationId;
      const numbers = await twilioService.searchAvailableNumbersByOrgId(
        currentOrgId,
        areaCode as string | undefined,
        (country as string) || 'US'
      );
      res.json(numbers);
    } catch (error) {
      res.status(500).json({ error: "Failed to search available phone numbers" });
    }
  });

  app.post("/api/twilio/purchase", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { phoneNumber } = req.body;
      if (!phoneNumber) {
        return res.status(400).json({ error: "Phone number is required" });
      }
      const currentOrgId = req.orgContext!.organizationId;
      const result = await twilioService.purchasePhoneNumberByOrgId(currentOrgId, phoneNumber);
      res.json(result);
    } catch (error) {
      res.status(500).json({ error: "Failed to purchase phone number" });
    }
  });

  // ===== BILLING CONFIG =====
  app.get("/api/billing-config", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const config = await storage.getBillingConfig();
      res.json(config);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch billing config" });
    }
  });

  app.patch("/api/billing-config", requireRole("platform_admin"), async (req, res) => {
    try {
      const data = insertBillingConfigSchema.partial().parse(req.body);
      const config = await storage.updateBillingConfig(data);
      res.json(config);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to update billing config" });
    }
  });

  // ===== ORGANIZATION BILLING SETTINGS =====
  app.get("/api/org/:orgId/billing-settings", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { orgId } = req.params;
      const org = await storage.getOrganization(orgId);
      if (!org) {
        return res.status(404).json({ error: "Organization not found" });
      }
      res.json({
        billingCycleDay: org.billingCycleDay || 1,
        organizationName: org.name,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch organization billing settings" });
    }
  });

  // ===== USAGE LOGS =====
  app.get("/api/usage-logs", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { portalId, startDate } = req.query;
      const logs = await storage.getUsageLogs(
        req.orgContext!.organizationId,
        portalId as string | undefined,
        startDate ? new Date(startDate as string) : undefined
      );
      res.json(logs);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch usage logs" });
    }
  });

  app.get("/api/usage-logs/stats", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { startDate, endDate } = req.query;
      const start = startDate ? new Date(startDate as string) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const end = endDate ? new Date(endDate as string) : new Date();
      
      const stats = await storage.getUsageStats(req.orgContext!.organizationId, start, end);
      res.json(stats);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch usage stats" });
    }
  });

  app.post("/api/usage-logs", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertUsageLogSchema.parse(req.body);
      const log = await storage.createUsageLog({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.status(201).json(log);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create usage log" });
    }
  });

  // ===== ROUTING RULES =====
  app.get("/api/routing-rules", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { brand } = req.query;
      const rules = await storage.getRoutingRules(req.orgContext!.organizationId, brand as string | undefined);
      res.json(rules);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch routing rules" });
    }
  });

  app.get("/api/routing-rules/:id", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const rule = await storage.getRoutingRule(req.params.id, req.orgContext!.organizationId);
      if (!rule) {
        return res.status(404).json({ error: "Routing rule not found" });
      }
      res.json(rule);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch routing rule" });
    }
  });

  app.post("/api/routing-rules", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertRoutingRuleSchema.parse(req.body);
      const rule = await storage.createRoutingRule({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.status(201).json(rule);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create routing rule" });
    }
  });

  app.patch("/api/routing-rules/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertRoutingRuleSchema.partial().parse(req.body);
      const rule = await storage.updateRoutingRule(req.params.id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      if (!rule) {
        return res.status(404).json({ error: "Routing rule not found" });
      }
      res.json(rule);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to update routing rule" });
    }
  });

  app.delete("/api/routing-rules/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      await storage.deleteRoutingRule(req.params.id, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      res.status(500).json({ error: "Failed to delete routing rule" });
    }
  });

  // ===== NOTIFICATION COUNTS =====
  app.get("/api/notifications/counts", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      let phoneNumbers: string[] | undefined;
      
      if (req.orgContext!.role === 'salesperson') {
        const userNumbers = await storage.getNumbersByMembershipId(req.orgContext!.membershipId);
        const allNumbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
        const teamNumbers = allNumbers.filter((n: any) => n.isTeamNumber).map((n: any) => n.phoneNumber);
        phoneNumbers = [...new Set([...userNumbers, ...teamNumbers])];
      }
      
      // Use optimized count queries instead of fetching all records
      const [missedCalls, unreadSms] = await Promise.all([
        storage.getMissedCallsCount(req.orgContext!.organizationId, phoneNumbers),
        storage.getUnreadSmsCount(req.orgContext!.organizationId, phoneNumbers)
      ]);
      
      res.json({ missedCalls, unreadSms });
    } catch (error) {
      console.error('Error fetching notification counts:', error);
      res.status(500).json({ error: "Failed to fetch notification counts" });
    }
  });

  // ===== CALL EVENTS =====
  app.get("/api/calls", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { limit } = req.query;
      const parsedLimit = limit ? parseInt(limit as string) : 100;
      
      let phoneNumbers: string[] | undefined;
      
      if (req.orgContext!.role === 'salesperson') {
        const userNumbers = await storage.getNumbersByMembershipId(req.orgContext!.membershipId);
        const allNumbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
        const teamNumbers = allNumbers.filter((n: any) => n.isTeamNumber).map((n: any) => n.phoneNumber);
        phoneNumbers = [...new Set([...userNumbers, ...teamNumbers])];
        
        if (phoneNumbers.length === 0) {
          return res.json([]);
        }
      }
      
      const events = await storage.getCallEvents(req.orgContext!.organizationId, parsedLimit, phoneNumbers);
      const enrichedEvents = await enrichCallEventsWithContacts(events, req.orgContext!.organizationId);
      res.json(enrichedEvents);
    } catch (error) {
      console.error('Error fetching call events:', error);
      res.status(500).json({ error: "Failed to fetch call events" });
    }
  });

  // ===== SMS EVENTS =====
  app.get("/api/sms", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { limit } = req.query;
      const parsedLimit = limit ? parseInt(limit as string) : 100;
      
      let phoneNumbers: string[] | undefined;
      
      if (req.orgContext!.role === 'salesperson') {
        const userNumbers = await storage.getNumbersByMembershipId(req.orgContext!.membershipId);
        const allNumbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
        const teamNumbers = allNumbers.filter((n: any) => n.isTeamNumber).map((n: any) => n.phoneNumber);
        phoneNumbers = [...new Set([...userNumbers, ...teamNumbers])];
        
        if (phoneNumbers.length === 0) {
          return res.json([]);
        }
      }
      
      const events = await storage.getSmsEvents(req.orgContext!.organizationId, parsedLimit, phoneNumbers);
      res.json(events);
    } catch (error) {
      console.error('Error fetching SMS events:', error);
      res.status(500).json({ error: "Failed to fetch SMS events" });
    }
  });

  // ===== VOICEMAILS =====
  app.get("/api/voicemails", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { limit } = req.query;
      const voicemails = await storage.getVoicemails(req.orgContext!.organizationId, limit ? parseInt(limit as string) : 100);
      res.json(voicemails);
    } catch (error) {
      console.error('Error fetching voicemails:', error);
      res.status(500).json({ error: "Failed to fetch voicemails" });
    }
  });

  // Get unassigned voicemails (General Inbox - voicemails without a box)
  // NOTE: This route MUST be defined before /api/voicemails/:recordingSid/audio to prevent route collision
  app.get("/api/voicemails/unassigned", requireRole("platform_admin", "admin", "salesperson"), async (req: any, res) => {
    try {
      const { organizationId } = req.orgContext!;
      const includeDeleted = req.query.includeDeleted === 'true';
      
      if (organizationId === "ALL") {
        return res.status(400).json({ error: "Please select an organization" });
      }
      
      const voicemails = await storage.getUnassignedVoicemails(organizationId, includeDeleted);
      const enrichedVoicemails = await enrichVoicemailsWithContacts(voicemails, organizationId);
      
      // Disable caching to ensure enriched data is always fresh
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.set('Vary', '*');
      res.set('Surrogate-Control', 'no-store');
      res.json(enrichedVoicemails);
    } catch (error) {
      console.error("Error fetching unassigned voicemails:", error);
      res.status(500).json({ error: "Failed to fetch unassigned voicemails" });
    }
  });

  // ===== CALL LOGS (with recordings) =====
  app.get("/api/call-logs", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { limit } = req.query;
      const callLogs = await storage.getCallLogs(req.orgContext!.organizationId, limit ? parseInt(limit as string) : 100);
      res.json(callLogs);
    } catch (error) {
      console.error('Error fetching call logs:', error);
      res.status(500).json({ error: "Failed to fetch call logs" });
    }
  });

  // Secure proxy endpoint for call recordings (validates org ownership)
  app.get("/api/recordings/:callSid/audio", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { callSid } = req.params;
      
      // Verify the call belongs to the user's organization
      const callLog = await storage.getCallLogByCallSid(callSid);
      
      if (!callLog) {
        return res.status(404).json({ error: "Recording not found" });
      }
      
      if (callLog.organizationId !== req.orgContext!.organizationId) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      if (!callLog.recordingUrl) {
        return res.status(404).json({ error: "No recording available" });
      }
      
      // Fetch recording from Twilio and stream it to the client
      const response = await fetch(callLog.recordingUrl, {
        headers: {
          'Authorization': 'Basic ' + Buffer.from(`${process.env.TWILIO_ACCOUNT_SID}:${process.env.TWILIO_AUTH_TOKEN}`).toString('base64'),
        },
      });
      
      if (!response.ok) {
        console.error('Failed to fetch recording from Twilio:', response.statusText);
        return res.status(500).json({ error: "Failed to load recording" });
      }
      
      // Set appropriate headers
      res.setHeader('Content-Type', response.headers.get('content-type') || 'audio/mpeg');
      res.setHeader('Content-Length', response.headers.get('content-length') || '0');
      
      // Stream the audio
      const buffer = await response.arrayBuffer();
      res.send(Buffer.from(buffer));
    } catch (error) {
      console.error('Error proxying recording:', error);
      res.status(500).json({ error: "Failed to load recording" });
    }
  });

  // Proxy voicemail recordings (authenticated playback)
  app.get("/api/voicemails/:recordingSid/audio", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { recordingSid } = req.params;
      
      // Verify the voicemail belongs to the user's organization
      const voicemail = await storage.getVoicemailByRecordingSid(recordingSid);
      
      if (!voicemail) {
        return res.status(404).json({ error: "Voicemail not found" });
      }
      
      if (voicemail.organizationId !== req.orgContext!.organizationId) {
        return res.status(403).json({ error: "Access denied" });
      }
      
      // Try fetching with .mp3 extension (often publicly accessible)
      const mp3Url = voicemail.recordingUrl + '.mp3';
      let response = await fetch(mp3Url);
      
      // If public access fails, try with authentication
      if (!response.ok) {
        // Parent-account credentials can read recordings in any org subaccount;
        // the separate AIPP account uses its own credentials.
        const urlAccount = voicemail.recordingUrl.match(/Accounts\/([^/]+)/)?.[1];
        const isAipp = Boolean(urlAccount && urlAccount === process.env.AIPP_TWILIO_ACCOUNT_SID);
        const accountSid = isAipp ? process.env.AIPP_TWILIO_ACCOUNT_SID : process.env.TWILIO_ACCOUNT_SID;
        const authToken = isAipp ? process.env.AIPP_TWILIO_AUTH_TOKEN : process.env.TWILIO_AUTH_TOKEN;

        response = await fetch(voicemail.recordingUrl, {
          headers: {
            'Authorization': 'Basic ' + Buffer.from(`${accountSid}:${authToken}`).toString('base64'),
          },
        });
      }
      
      if (!response.ok) {
        console.error('Failed to fetch voicemail from Twilio:', response.statusText);
        return res.status(500).json({ error: "Failed to load voicemail" });
      }
      
      // Set appropriate headers
      res.setHeader('Content-Type', response.headers.get('content-type') || 'audio/mpeg');
      const contentLength = response.headers.get('content-length');
      if (contentLength) {
        res.setHeader('Content-Length', contentLength);
      }
      
      // Stream the audio
      const buffer = await response.arrayBuffer();
      res.send(Buffer.from(buffer));
    } catch (error) {
      console.error('Error proxying voicemail:', error);
      res.status(500).json({ error: "Failed to load voicemail" });
    }
  });

  // Get contact activity (calls + SMS) for a specific phone number
  app.get("/api/contacts/:phoneNumber/activity", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const phoneNumber = decodeURIComponent(req.params.phoneNumber);
      const activity = await storage.getContactActivity(req.orgContext!.organizationId, phoneNumber);
      res.json(activity);
    } catch (error) {
      console.error('Error fetching contact activity:', error);
      res.status(500).json({ error: "Failed to fetch contact activity" });
    }
  });

  // ===== CONVERSATIONS & MESSAGES =====
  app.get("/api/conversations", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    const listStarted = Date.now();
    try {
      // Check if salesperson has portal mappings (required for viewing conversations)
      if (req.orgContext!.role === 'salesperson') {
        const portalMapping = await storage.getPortalUserByMembership(req.orgContext!.membershipId);
        if (!portalMapping) {
          return res.status(403).json({ 
            error: "Account not fully set up",
            message: "You need to be mapped to a CRM portal before you can access messages. Please contact your administrator."
          });
        }
      }

      const { portalId, scope } = req.query;
      const authUserId = getUserId(req);
      const userMemberships = await storage.getUserMemberships(authUserId);
      const userOrgIds = Array.from(new Set(userMemberships.map(m => m.organizationId).filter(Boolean))) as string[];
      const isPlatformAdmin = req.orgContext!.role === 'platform_admin';
      
      console.log('[Conversations] Query params:', { portalId, scope, role: req.orgContext!.role, membershipId: req.orgContext!.membershipId, isPlatformAdmin, orgCount: userOrgIds.length });
      
      let phoneNumbers: string[] | undefined;
      
      // For salespersons, always filter by their assigned phone numbers
      // For admins/platform_admins, filter by assigned numbers only if scope=personal
      const shouldFilterByUser = req.orgContext!.role === 'salesperson' || scope === 'personal';
      
      console.log('[Conversations] shouldFilterByUser:', shouldFilterByUser);
      
      if (shouldFilterByUser) {
        // Collect numbers from ALL orgs the user belongs to.
        // Salespersons in multiple orgs (e.g. Acme + Globex) must be able
        // to see every conversation tied to their assigned numbers regardless of
        // which org is currently active. The phone-number filter prevents leakage.
        const numbersForScope: string[] = [];
        const scopedNumberGroups = await Promise.all(userMemberships.map(async membership => {
          if (!membership.organizationId) return [];
          const [memberNumbers, orgNumbers] = await Promise.all([
            storage.getNumbersByMembershipId(membership.id),
            storage.getNumberAssignments(membership.organizationId),
          ]);
          const orgTeamNumbers = orgNumbers.filter((n: any) => n.isTeamNumber).map((n: any) => n.phoneNumber);
          return [...memberNumbers, ...orgTeamNumbers];
        }));
        for (const group of scopedNumberGroups) numbersForScope.push(...(group || []));
        phoneNumbers = Array.from(new Set(numbersForScope));
        
        console.log('[Conversations] User numbers (across all orgs):', phoneNumbers);
        
        if (phoneNumbers.length === 0) {
          console.log('[Conversations] No numbers assigned, returning empty');
          return res.json([]);
        }
      }
      
      // For platform admins with multiple orgs (non-personal scope), fetch all orgs without phone filter.
      // For salespersons and admins with scope=personal: fetch across all their orgs filtered by their numbers.
      let allConversations: any[] = [];
      if (isPlatformAdmin && userOrgIds.length > 1 && !shouldFilterByUser) {
        const groups = await Promise.all(userOrgIds.map(async orgId => {
          const orgConvs = await storage.getConversations(orgId, portalId as string | undefined, undefined);
          return orgConvs.map((c: any) => ({ ...c, organizationId: orgId }));
        }));
        allConversations = groups.flat();
        allConversations.sort((a: any, b: any) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
        console.log(`[Conversations] Cross-org admin: fetched ${allConversations.length} conversations across ${userOrgIds.length} orgs`);
      } else if (shouldFilterByUser && userOrgIds.length > 1) {
        // Salespersons + admins with scope=personal: fetch across ALL their orgs, filtered by their numbers
        const groups = await Promise.all(userOrgIds.map(async orgId => {
          const orgConvs = await storage.getConversations(orgId, portalId as string | undefined, phoneNumbers);
          return orgConvs.map((c: any) => ({ ...c, organizationId: orgId }));
        }));
        allConversations = groups.flat();
        allConversations.sort((a: any, b: any) => new Date(b.lastMessageAt).getTime() - new Date(a.lastMessageAt).getTime());
        console.log(`[Conversations] Cross-org fetch: ${allConversations.length} conversations across ${userOrgIds.length} orgs`);
      } else {
        const convs = await storage.getConversations(
          req.orgContext!.organizationId, 
          portalId as string | undefined,
          phoneNumbers
        );
        allConversations = convs as any[];
      }
      
      const conversations = allConversations;
      
      const allPortals = (await Promise.all(userOrgIds.map(orgId => storage.getPortals(orgId)))).flat();
      const portalMap = new Map(allPortals.map(p => [p.id, { hubspotPortalId: p.hubspotPortalId, name: p.name, accessToken: p.accessToken }]));
      const databaseMs = Date.now() - listStarted;

      // Return stored conversations immediately. CRM name enrichment runs in a
      // bounded worker, not on the HTTP loading path. Cache misses and dedupe
      // concurrent refreshes; scope keys to authorized portals and each org.
      const contactInfoByConversation = new Map<string, ConversationContactInfo>();
      const attemptedKeys = new Set<string>();
      let newLookups = 0;
      for (const conv of conversations as any[]) {
        if (conv.contactName || conv.hubspotContactId) continue;
        const orgId = conv.organizationId || req.orgContext!.organizationId;
        // Preserve cross-portal search, but only within the requesting user's
        // authorized memberships. Include that exact portal scope in the key.
        const portalsWithTokens = allPortals.filter(p => p.accessToken);
        if (!portalsWithTokens.length) continue;
        const key = JSON.stringify([orgId, conv.phoneNumber, portalsWithTokens.map(p => p.id).sort()]);
        if (!attemptedKeys.has(key) && !conversationContacts.isSettledOrPending(key)) {
          if (newLookups >= 5) continue;
          newLookups++;
        }
        attemptedKeys.add(key);
        const targets = (conversations as any[]).filter(c =>
          (c.organizationId || req.orgContext!.organizationId) === orgId &&
          c.phoneNumber === conv.phoneNumber && !c.contactName && !c.hubspotContactId
        );
        const info = conversationContacts.getOrSchedule(key, async signal => {
          for (const portal of portalsWithTokens) {
            const contact = await hubspotService.searchContactByPhone(portal, conv.phoneNumber, {
              signal, throwOnError: true,
            });
            if (!contact) continue;
            const properties = contact.properties as Record<string, string | undefined>;
            const name = properties.hs_searchable_calculated_name ||
              [properties.firstname, properties.lastname].filter(Boolean).join(" ") ||
              properties.email || conv.phoneNumber;
            signal.throwIfAborted();
            for (const target of targets) {
              await storage.updateConversation(target.id, orgId, {
                contactName: name, hubspotContactId: contact.id, portalId: portal.id,
              });
            }
            return {
              contactName: name, hubspotContactId: contact.id, portalId: portal.id,
              portalName: portal.name,
              hubspotUrl: `https://app.hubspot.com/contacts/${portal.hubspotPortalId}/contact/${contact.id}`,
            };
          }
          return null;
        });
        if (info) contactInfoByConversation.set(conv.id, info);
      }
      
      // Add hubspotUrl and contactPortalName to conversations
      const conversationsWithUrls = (conversations as any[]).map((conv: any) => {
        let hubspotUrl = null;
        let contactPortalName = null;
        let contactName = conv.contactName;
        let hubspotContactId = conv.hubspotContactId;
        
        // If conversation already has portal/contact info, build URL
        if (conv.portalId) {
          const portalInfo = portalMap.get(conv.portalId);
          if (portalInfo) {
            contactPortalName = portalInfo.name;
            if (conv.hubspotContactId) {
              hubspotUrl = `https://app.hubspot.com/contacts/${portalInfo.hubspotPortalId}/contact/${conv.hubspotContactId}`;
            }
          }
        }
        
        // If still missing contact info, use cross-portal lookup results
        if (!hubspotUrl && contactInfoByConversation.has(conv.id)) {
          const looked = contactInfoByConversation.get(conv.id)!;
          contactName = contactName || looked.contactName;
          hubspotContactId = hubspotContactId || looked.hubspotContactId;
          contactPortalName = contactPortalName || looked.portalName;
          hubspotUrl = looked.hubspotUrl;
        }
        
        return { ...conv, contactName, hubspotContactId, hubspotUrl, contactPortalName, contactPortalId: conv.portalId };
      });
      
      // Log first few conversations to verify data
      console.log('[Conversations] First 3:', conversationsWithUrls.slice(0, 3).map((c: any) => ({
        phone: c.phoneNumber,
        contactName: c.contactName,
        portal: c.contactPortalName,
        hubspotUrl: c.hubspotUrl
      })));
      
      // Trim preview to 60 chars before sending to client (reduces wire size significantly)
      const trimmedConversations = conversationsWithUrls.map((c: any) => ({
        ...c,
        lastMessagePreview: c.lastMessagePreview ? c.lastMessagePreview.slice(0, 60) : null,
      }));

      res.json(trimmedConversations);
      console.log(`[Conversations Performance] databaseMs=${databaseMs} totalMs=${Date.now() - listStarted} rows=${trimmedConversations.length} newLookups=${newLookups}`);
    } catch (error) {
      console.error('Error fetching conversations:', error);
      res.status(500).json({ error: "Failed to fetch conversations" });
    }
  });

  // Helper: for platform admins, find conversation across all their orgs
  async function findConversationCrossOrg(req: any, conversationId: string): Promise<{ conversation: any; orgId: string } | null> {
    // Try current org first
    const conv = await storage.getConversation(conversationId, req.orgContext!.organizationId);
    if (conv) return { conversation: conv, orgId: req.orgContext!.organizationId };
    
    // Try other orgs the user belongs to (not just platform admins)
    const authUserId = getUserId(req);
    const memberships = await storage.getUserMemberships(authUserId);
    for (const m of memberships) {
      if (m.organizationId && m.organizationId !== req.orgContext!.organizationId) {
        const crossConv = await storage.getConversation(conversationId, m.organizationId);
        if (crossConv) return { conversation: crossConv, orgId: m.organizationId };
      }
    }
    return null;
  }

  app.get("/api/conversations/:id", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const result = await findConversationCrossOrg(req, req.params.id);
      if (!result) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      res.json(result.conversation);
    } catch (error) {
      console.error('Error fetching conversation:', error);
      res.status(500).json({ error: "Failed to fetch conversation" });
    }
  });

  app.get("/api/conversations/:id/messages", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { limit } = req.query;
      const result = await findConversationCrossOrg(req, req.params.id);
      const orgId = result?.orgId || req.orgContext!.organizationId;
      const messages = await storage.getMessages(
        req.params.id,
        orgId,
        limit ? parseInt(limit as string) : undefined
      );
      
      const messagesWithMedia = await Promise.all(
        messages.map(async (message) => {
          const media = await storage.getMessageMedia(message.id);
          // Convert Twilio media URLs to use our proxy for authentication
          const proxiedMedia = media.map(m => ({
            ...m,
            url: m.url.includes('api.twilio.com') 
              ? `/api/media/proxy?url=${encodeURIComponent(m.url)}`
              : m.url
          }));
          return { ...message, media: proxiedMedia };
        })
      );
      
      // Disable caching to ensure real-time message updates
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.json(messagesWithMedia);
    } catch (error) {
      console.error('Error fetching messages:', error);
      res.status(500).json({ error: "Failed to fetch messages" });
    }
  });
  
  // Twilio media proxy - serves Twilio media files with authentication
  app.get("/api/media/proxy", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { url } = req.query;
      
      if (!url || typeof url !== 'string') {
        return res.status(400).json({ error: "Missing url parameter" });
      }
      
      // Only allow Twilio URLs for security
      if (!url.includes('api.twilio.com')) {
        return res.status(403).json({ error: "Only Twilio media URLs are allowed" });
      }
      
      const accountSid = process.env.TWILIO_ACCOUNT_SID;
      const authToken = process.env.TWILIO_AUTH_TOKEN;
      
      if (!accountSid || !authToken) {
        return res.status(500).json({ error: "Twilio credentials not configured" });
      }
      
      // Fetch the media from Twilio with Basic Auth
      const authHeader = Buffer.from(`${accountSid}:${authToken}`).toString('base64');
      const response = await fetch(url, {
        headers: {
          'Authorization': `Basic ${authHeader}`
        }
      });
      
      if (!response.ok) {
        console.error(`[MediaProxy] Failed to fetch Twilio media: ${response.status}`);
        return res.status(response.status).json({ error: "Failed to fetch media" });
      }
      
      // Forward content type and body
      const contentType = response.headers.get('content-type') || 'application/octet-stream';
      res.set('Content-Type', contentType);
      res.set('Cache-Control', 'private, max-age=3600'); // Cache for 1 hour
      
      const buffer = await response.arrayBuffer();
      res.send(Buffer.from(buffer));
    } catch (error) {
      console.error('[MediaProxy] Error proxying media:', error);
      res.status(500).json({ error: "Failed to proxy media" });
    }
  });

  // MMS media upload endpoint - uploads images to object storage for MMS sending
  app.post("/api/media/upload", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { filename, contentType, data } = req.body;
      
      if (!filename || !contentType || !data) {
        return res.status(400).json({ error: "Missing required fields: filename, contentType, data" });
      }
      
      if (!contentType.startsWith('image/') && !contentType.startsWith('video/')) {
        return res.status(400).json({ error: "Only image and video files are allowed for MMS" });
      }
      
      const buffer = Buffer.from(data, 'base64');
      const maxSize = 5 * 1024 * 1024;
      if (buffer.length > maxSize) {
        return res.status(400).json({ error: "File too large. Maximum size is 5MB for MMS." });
      }
      
      const userId = getUserId(req);
      const objectStorageService = new ObjectStorageService();
      const { uploadURL, objectId } = await objectStorageService.getObjectEntityUploadURL();
      
      const uploadResponse = await fetch(uploadURL, {
        method: 'PUT',
        headers: { 'Content-Type': contentType },
        body: buffer,
      });
      
      if (!uploadResponse.ok) {
        console.error('[MediaUpload] Failed to upload to signed URL:', uploadResponse.status);
        return res.status(500).json({ error: "Failed to upload media" });
      }
      
      const objectPath = `/objects/uploads/${objectId}`;
      const objectFile = await objectStorageService.getObjectEntityFile(objectPath);
      await objectStorageService.setObjectAclPolicyOnFile(objectFile, {
        owner: userId,
        visibility: "public",
      });
      
      const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
      const publicUrl = `${baseUrl}${objectPath}`;
      
      console.log(`[MediaUpload] Uploaded ${filename} (${buffer.length} bytes) -> ${publicUrl}`);
      
      res.json({ 
        url: publicUrl,
        filename: objectId,
        contentType,
        size: buffer.length
      });
    } catch (error: any) {
      console.error('[MediaUpload] Error:', error);
      res.status(500).json({ error: "Failed to upload media" });
    }
  });
  
  // MMS media serve endpoint (legacy - redirects to object storage path)
  app.get("/api/media/mms/:filename(*)", async (req, res) => {
    try {
      const { filename } = req.params;
      if (!filename) {
        return res.status(400).json({ error: "Missing filename" });
      }
      res.redirect(301, `/objects/uploads/${filename}`);
    } catch (error) {
      console.error('[MediaServe] Error:', error);
      res.status(500).json({ error: "Failed to serve media" });
    }
  });

  app.post("/api/conversations/:id/messages", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      // Check if salesperson has portal mappings (required for sending messages)
      if (req.orgContext!.role === 'salesperson') {
        const portalMapping = await storage.getPortalUserByMembership(req.orgContext!.membershipId);
        if (!portalMapping) {
          return res.status(403).json({ 
            error: "Account not fully set up",
            message: "You need to be mapped to a CRM portal before you can send messages. Please contact your administrator."
          });
        }
      }

      const messageData = insertMessageSchema.parse({
        ...req.body,
        conversationId: req.params.id,
        direction: 'outbound',
      });

      // Get conversation and verify it exists (cross-org for platform admins)
      const convResult = await findConversationCrossOrg(req, req.params.id);
      if (!convResult) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      const conversation = convResult.conversation;
      const convOrgId = convResult.orgId;

      const replyUsage = await checkUsageAllowed(convOrgId, 'sms_out');
      if (!replyUsage.allowed) {
        return res.status(402).json({ error: replyUsage.reason, message: replyUsage.reason });
      }

      // IMPORTANT: Use the conversation's ourNumber for replies to maintain proper isolation
      // This ensures replies always go out from the same number the conversation is tied to
      const replyFromNumber = conversation.ourNumber || messageData.fromNumber;

      // Enrich conversation with contact info if not already present
      if (messageData.portalId && (!conversation.contactName || !conversation.hubspotContactId)) {
        const portal = await storage.getPortal(messageData.portalId, convOrgId);
        if (portal?.accessToken) {
          try {
            const contact = await hubspotService.searchContactByPhone(portal, messageData.toNumber);
            if (contact) {
              const firstName = contact.properties.firstname || '';
              const lastName = contact.properties.lastname || '';
              const contactName = `${firstName} ${lastName}`.trim() || contact.properties.email || 'Unknown Contact';
              
              await storage.updateConversation(conversation.id, convOrgId, {
                contactName,
                hubspotContactId: contact.id,
              });
            }
          } catch (error) {
            console.error('Error enriching conversation with contact data:', error);
          }
        }
      }

      let twilioMessage;
      try {
        // Rewrite media URLs to use production BASE_URL so Twilio can fetch them
        const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
        const rewrittenMediaUrls = req.body.mediaUrls?.map((m: any) => {
          const url = m.url;
          if (url && url.includes('/objects/')) {
            const objectPath = url.substring(url.indexOf('/objects/'));
            return `${baseUrl}${objectPath}`;
          }
          return url;
        });
        if (rewrittenMediaUrls?.length) {
          console.log('[Thread Reply] Media URLs rewritten:', rewrittenMediaUrls);
        }
        twilioMessage = await twilioService.sendSms({
          from: replyFromNumber,
          to: messageData.toNumber,
          body: messageData.body || '',
          mediaUrl: rewrittenMediaUrls,
        });
      } catch (twilioError) {
        console.error('Error sending SMS via Twilio:', twilioError);
        const failedMessage = await storage.createMessage({
          ...messageData,
          fromNumber: replyFromNumber,
          organizationId: convOrgId,
          status: 'failed',
          errorMessage: twilioError instanceof Error ? twilioError.message : String(twilioError),
        });
        return res.status(500).json({ 
          error: "Failed to send message",
          details: twilioError instanceof Error ? twilioError.message : String(twilioError),
          message: failedMessage
        });
      }

      const statusMap: Record<string, any> = {
        'queued': 'queued',
        'sending': 'sending',
        'sent': 'sent',
        'delivered': 'delivered',
        'undelivered': 'undelivered',
        'failed': 'failed',
      };

      const message = await storage.createMessage({
        ...messageData,
        fromNumber: replyFromNumber,
        organizationId: convOrgId,
        messageSid: twilioMessage.messageSid,
        status: statusMap[twilioMessage.status] || 'queued',
      });

      // Thread replies weren't counted as usage before; count them for billing.
      try {
        const replyBilling = await storage.getBillingConfig();
        const replyRate = parseFloat(replyBilling.smsRate);
        await storage.createUsageLog({
          organizationId: convOrgId,
          portalId: messageData.portalId || conversation.portalId || null,
          eventType: 'SMS_OUT',
          twilioSid: twilioMessage.messageSid,
          durationSeconds: 0,
          segments: 1,
          twilioCost: replyRate.toString(),
          billableUsageCost: replyRate.toString(),
        });
      } catch (usageErr) {
        console.error('[Thread Reply] Failed to log usage:', usageErr);
      }

      if (req.body.mediaUrls && Array.isArray(req.body.mediaUrls)) {
        for (const mediaUrl of req.body.mediaUrls) {
          await storage.createMessageMedia({
            messageId: message.id,
            contentType: mediaUrl.contentType || 'image/jpeg',
            url: mediaUrl.url,
            size: mediaUrl.size,
            filename: mediaUrl.filename,
          });
        }
      }

      const media = await storage.getMessageMedia(message.id);
      const messageWithMedia = { ...message, media };

      // HubSpot logging — fire-and-forget so reply is never blocked by CRM errors
      (async () => {
        try {
          const replyPortalId = messageData.portalId || conversation.portalId;
          if (!replyPortalId) return;

          const replyPortal = await storage.getPortal(replyPortalId, convOrgId);
          if (!replyPortal?.accessToken) return;

          const contact = await hubspotService.searchContactByPhone(replyPortal, messageData.toNumber);
          if (contact) {
            await hubspotService.createSmsNote(replyPortal, contact.id, {
              body: messageData.body || '',
              fromNumber: replyFromNumber,
              toNumber: messageData.toNumber,
              direction: 'OUTBOUND',
            });
            console.log(`[Thread Reply] Logged to HubSpot portal: ${replyPortal.name}`);

            // Update conversation contact name if still missing
            if (!conversation.contactName) {
              const firstName = contact.properties?.firstname || '';
              const lastName = contact.properties?.lastname || '';
              const contactName = `${firstName} ${lastName}`.trim() || contact.properties?.email;
              if (contactName) {
                await storage.updateConversation(conversation.id, convOrgId, {
                  contactName,
                  hubspotContactId: contact.id,
                });
              }
            }
          } else {
            console.log(`[Thread Reply] Contact not found in HubSpot for number: ${messageData.toNumber}`);
          }
        } catch (hsError) {
          console.error('[Thread Reply] HubSpot logging error:', hsError);
        }
      })();

      res.status(201).json(messageWithMedia);
    } catch (error) {
      console.error('Error creating message:', error);
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      res.status(500).json({ error: "Failed to create message" });
    }
  });

  app.patch("/api/conversations/:id/read", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const result = await findConversationCrossOrg(req, req.params.id);
      const orgId = result?.orgId || req.orgContext!.organizationId;
      await storage.markConversationAsRead(req.params.id, orgId);
      res.status(204).send();
    } catch (error) {
      console.error('Error marking conversation as read:', error);
      res.status(500).json({ error: "Failed to mark conversation as read" });
    }
  });

  app.patch("/api/conversations/:id/unread", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const result = await findConversationCrossOrg(req, req.params.id);
      const orgId = result?.orgId || req.orgContext!.organizationId;
      await storage.updateConversation(req.params.id, orgId, {
        unreadCount: 1,
      });
      res.status(204).send();
    } catch (error) {
      console.error('Error marking conversation as unread:', error);
      res.status(500).json({ error: "Failed to mark conversation as unread" });
    }
  });

  // Delete a conversation and its messages
  app.delete("/api/conversations/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const conversation = await storage.getConversation(req.params.id, req.orgContext!.organizationId);
      if (!conversation) {
        return res.status(404).json({ error: "Conversation not found" });
      }
      
      await storage.deleteConversation(req.params.id, req.orgContext!.organizationId);
      res.status(204).send();
    } catch (error) {
      console.error('Error deleting conversation:', error);
      res.status(500).json({ error: "Failed to delete conversation" });
    }
  });

  app.post("/api/conversations/:id/refresh-contact", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const conversation = await storage.getConversation(req.params.id, req.orgContext!.organizationId);
      if (!conversation) {
        return res.status(404).json({ error: "Conversation not found" });
      }

      // Search portals for the contact (own org only unless HUBSPOT_CROSS_ORG_LOGGING=true)
      const allOrgs = await orgsForHubSpotFanout(req.orgContext!.organizationId);
      let foundContact: any = null;
      let foundPortalId: string | null = null;
      
      // If conversation has a portal, try that first
      if (conversation.portalId) {
        const portal = await storage.getPortal(conversation.portalId, req.orgContext!.organizationId);
        if (portal?.accessToken) {
          foundContact = await hubspotService.searchContactByPhone(portal, conversation.phoneNumber);
          if (foundContact) foundPortalId = portal.id;
        }
      }
      
      // If not found, search all portals across all orgs
      if (!foundContact) {
        for (const org of allOrgs) {
          const orgPortals = await storage.getPortals(org.id);
          for (const p of orgPortals) {
            if (p.accessToken && p.id !== conversation.portalId) {
              try {
                const contact = await hubspotService.searchContactByPhone(p, conversation.phoneNumber);
                if (contact) {
                  foundContact = contact;
                  foundPortalId = p.id;
                  break;
                }
              } catch (err) {}
            }
          }
          if (foundContact) break;
        }
      }
      
      if (!foundContact) {
        return res.status(404).json({ error: "No contact found for this phone number in any portal" });
      }

      const firstName = foundContact.properties?.firstname || '';
      const lastName = foundContact.properties?.lastname || '';
      const contactName = `${firstName} ${lastName}`.trim() || foundContact.properties?.email || 'Unknown Contact';

      const updateData: any = { contactName, hubspotContactId: foundContact.id };
      if (foundPortalId && !conversation.portalId) {
        updateData.portalId = foundPortalId;
      }
      
      await storage.updateConversation(conversation.id, req.orgContext!.organizationId, updateData);

      res.json({ success: true, contactName, hubspotContactId: foundContact.id });
    } catch (error) {
      console.error('Error refreshing contact:', error);
      res.status(500).json({ error: "Failed to refresh contact information" });
    }
  });

  // Bulk refresh all "Unknown Contact" conversations
  app.post("/api/conversations/refresh-all-unknown", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      // Get all conversations with Unknown Contact or null name
      const allConversations = await storage.getConversations(req.orgContext!.organizationId);
      const unknownConversations = allConversations.filter(
        c => c.contactName === 'Unknown Contact' || !c.contactName
      );

      if (unknownConversations.length === 0) {
        return res.json({ updated: 0, failed: 0, message: 'No unknown contacts to refresh' });
      }

      // Cross-portal search (own org only unless HUBSPOT_CROSS_ORG_LOGGING=true)
      const allOrgs = await orgsForHubSpotFanout(req.orgContext!.organizationId);
      const allPortals: any[] = [];
      for (const org of allOrgs) {
        const orgPortals = await storage.getPortals(org.id);
        allPortals.push(...orgPortals.filter((p: any) => p.accessToken));
      }
      
      let updated = 0;
      let failed = 0;

      for (const conversation of unknownConversations) {
        try {
          let foundContact: any = null;
          let foundPortalId: string | null = null;
          
          // Search ALL portals for the contact (conversation's portal first if available)
          const searchOrder = conversation.portalId 
            ? [
                ...allPortals.filter((p: any) => p.id === conversation.portalId),
                ...allPortals.filter((p: any) => p.id !== conversation.portalId),
              ]
            : allPortals;
          
          for (const portal of searchOrder) {
            try {
              const contact = await hubspotService.searchContactByPhone(portal, conversation.phoneNumber);
              if (contact) {
                foundContact = contact;
                foundPortalId = portal.id;
                break;
              }
            } catch (err) {}
          }

          if (!foundContact) {
            failed++;
            continue;
          }

          const firstName = foundContact.properties?.firstname || '';
          const lastName = foundContact.properties?.lastname || '';
          const contactName = `${firstName} ${lastName}`.trim() || foundContact.properties?.email || null;

          if (contactName && contactName !== 'Unknown Contact') {
            const updateData: any = { contactName, hubspotContactId: foundContact.id };
            if (foundPortalId && !conversation.portalId) {
              updateData.portalId = foundPortalId;
            }
            await storage.updateConversation(conversation.id, req.orgContext!.organizationId, updateData);
            updated++;
          } else {
            failed++;
          }
        } catch (error) {
          console.error(`Error refreshing conversation ${conversation.id}:`, error);
          failed++;
        }
      }

      res.json({ 
        updated, 
        failed, 
        total: unknownConversations.length,
        message: `Updated ${updated} contact names`
      });
    } catch (error) {
      console.error('Error bulk refreshing contacts:', error);
      res.status(500).json({ error: "Failed to refresh contact information" });
    }
  });

  // ===== DASHBOARD STATS =====
  app.get("/api/dashboard/stats", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      // Allow passing organizationId as query param for scoped stats (for platform admins viewing specific org)
      const queryOrgId = req.query.organizationId as string | undefined;
      const contextOrgId = req.orgContext!.organizationId;
      
      // Use query param if provided and valid, otherwise use context
      // For platform admins, they should pass a specific org to see org-specific stats
      const organizationId = queryOrgId && queryOrgId !== "ALL" ? queryOrgId : contextOrgId;
      
      console.log(`[DashboardStats] queryOrgId: ${queryOrgId}, contextOrgId: ${contextOrgId}, using: ${organizationId}`);
      
      const stats = await storage.getDashboardStats(organizationId);
      res.json(stats);
    } catch (error) {
      console.error('Error fetching dashboard stats:', error);
      res.status(500).json({ error: "Failed to fetch dashboard stats" });
    }
  });

  // ===== TWILIO PHONE NUMBER CONFIG =====
  
  app.get("/api/twilio/phone-config/:phoneNumber", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const phoneNumber = req.params.phoneNumber;
      const config = await twilioService.getPhoneNumberConfig(phoneNumber);
      
      if (!config) {
        return res.status(404).json({ error: "Phone number not found in Twilio" });
      }
      
      res.json(config);
    } catch (error) {
      console.error('Error getting phone config:', error);
      res.status(500).json({ error: "Failed to get phone config" });
    }
  });

  app.post("/api/twilio/update-webhook", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { phoneNumber } = req.body;
      
      if (!phoneNumber) {
        return res.status(400).json({ error: "Phone number is required" });
      }
      
      // Get the base URL from request
      const protocol = req.headers['x-forwarded-proto'] || req.protocol;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      const baseUrl = `${protocol}://${host}`;
      
      console.log(`Updating webhook for ${phoneNumber} with base URL: ${baseUrl}`);
      
      const success = await twilioService.updatePhoneNumberWebhook(phoneNumber, baseUrl);
      
      if (success) {
        res.json({ success: true, message: "Webhook updated successfully" });
      } else {
        res.status(500).json({ error: "Failed to update webhook" });
      }
    } catch (error) {
      console.error('Error updating webhook:', error);
      res.status(500).json({ error: "Failed to update webhook" });
    }
  });

  // ===== TWILIO WEBHOOKS =====
  
  app.post("/voice/inbound", async (req, res) => {
    console.log('[Inbound Call] Received webhook request:', JSON.stringify(req.body));
    try {
      const { From, To, CallSid } = req.body;
      console.log('[Inbound Call] From:', From, 'To:', To, 'CallSid:', CallSid);

      const context = await routingService.determineRoutingContext(From, To);
      console.log('[Inbound Call] Routing context:', JSON.stringify(context, null, 2));

      const inboundUsage = await checkUsageAllowed(context.organizationId, 'voice_in');
      if (!inboundUsage.allowed) {
        console.warn(`[Inbound Call] Blocked for org ${context.organizationId}: ${inboundUsage.reason}`);
        res.type('text/xml');
        return res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Sorry, this number can't take calls right now. Please try again later.</Say>
  <Hangup/>
</Response>`);
      }

      // Note: Don't set userId since it references the legacy users table
      // The assignedUser might be from auth_users which has a different ID structure
      const callEvent = await storage.createCallEvent({
        callSid: CallSid,
        direction: 'inbound',
        fromNumber: From,
        toNumber: To,
        portalId: context.portal?.id || null,
        userId: null, // Can't use auth_user id due to FK constraint to legacy users table
        status: 'ringing',
        duration: 0,
        organizationId: context.organizationId,
      });

      const twiml = await routingService.generateTwiMLForCall(context);
      res.type('text/xml');
      res.send(twiml);
    } catch (error) {
      console.error('Error handling inbound call:', error);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>We're experiencing technical difficulties. Please try again later.</Say>
  <Hangup/>
</Response>`);
    }
  });

  // Handle dial fallback for call forwarding
  app.post("/voice/dial-fallback", async (req, res) => {
    try {
      const { DialCallStatus, From, To } = req.body;
      const { portalId, forwardingNumber, alertsEnabled } = req.query;
      
      // Parse alerts setting (defaults to true if not specified for backward compatibility)
      const shouldSendAlerts = alertsEnabled !== '0';
      
      console.log(`[Dial Fallback] Status: ${DialCallStatus}, PortalId: ${portalId}`);
      console.log(`[Dial Fallback] ForwardingNumber: ${forwardingNumber || 'none'}, alertsEnabled query param: ${alertsEnabled}, shouldSendAlerts: ${shouldSendAlerts}`);
      console.log(`[Dial Fallback] From: ${From}, To: ${To}`);
      
      // If dial was successful, no need for fallback
      if (DialCallStatus === 'completed') {
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
        return;
      }
      
      // Dial failed (busy, no-answer, failed) - try forwarding if configured
      // Build queue name (default or portal-specific)
      let queueName = 'team-queue';
      if (portalId && typeof portalId === 'string') {
        // Use portal ID directly in queue name (UUIDs are XML-safe)
        queueName = `team-queue-${portalId}`;
      }
      
      if (forwardingNumber && typeof forwardingNumber === 'string') {
        const sanitizedNumber = forwardingNumber.replace(/[^\d+]/g, '');
        console.log(`[Dial Fallback] SIP ${DialCallStatus} - Forwarding to cell phone: ${sanitizedNumber}`);
        
        // Get caller info for SMS alert and whisper announcement
        const callerNumber = From || 'Unknown';
        const ourNumber = To || '';
        
        // Try to look up contact name from HubSpot for better caller identification
        let callerDisplay = callerNumber;
        console.log(`[Dial Fallback] Contact lookup starting - portalId: ${portalId}, From: ${From}`);
        if (portalId && typeof portalId === 'string' && From) {
          try {
            const portal = await storage.getPortalById(portalId);
            console.log(`[Dial Fallback] Portal found: ${portal?.name || 'null'}`);
            if (portal) {
              const contact = await hubspotService.searchContactByPhone(portal, From);
              console.log(`[Dial Fallback] Contact search result:`, contact ? { id: contact.id, firstname: contact.properties?.firstname, lastname: contact.properties?.lastname } : 'null');
              if (contact && contact.properties) {
                const { firstname, lastname } = contact.properties;
                if (firstname && lastname) {
                  callerDisplay = `${firstname} ${lastname}`;
                  console.log(`[Dial Fallback] Using contact name: ${callerDisplay}`);
                } else if (firstname || lastname) {
                  callerDisplay = firstname || lastname || callerNumber;
                  console.log(`[Dial Fallback] Using partial name: ${callerDisplay}`);
                } else {
                  console.log(`[Dial Fallback] Contact found but no name fields, using number`);
                }
              } else {
                console.log(`[Dial Fallback] No contact found for ${From}`);
              }
            }
          } catch (lookupError) {
            console.log(`[Dial Fallback] Contact lookup failed, using number: ${lookupError}`);
          }
        } else {
          console.log(`[Dial Fallback] Skipping contact lookup - missing portalId or From`);
        }
        
        // Send SMS alert and whisper only if alerts are enabled
        if (shouldSendAlerts) {
          // Send SMS alert FIRST so it arrives before the call rings on their cell
          if (twilioService.isConfigured() && ourNumber) {
            try {
              await twilioService.sendSms({
                to: sanitizedNumber,
                from: ourNumber,
                body: `Nuage Call: Incoming work call from ${callerDisplay}`,
              });
              console.log(`[Dial Fallback] SMS alert sent to ${sanitizedNumber} - waiting 2s for delivery`);
            } catch (smsError) {
              console.error(`[Dial Fallback] SMS alert failed:`, smsError);
            }
          }
          
          // Build whisper URL with caller info (plays announcement when cell phone answers)
          const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
          const whisperUrl = `${baseUrl}/voice/whisper?caller=${encodeURIComponent(callerDisplay)}`;
          
          console.log(`[Dial Fallback] Whisper URL: ${whisperUrl}`);
          
          // Forward call to cell phone showing OUR Nuage Call number as caller ID (so they recognize work calls)
          // Use url attribute on Number to play whisper announcement when answered
          // Add 2-second pause to allow SMS to arrive before phone starts ringing
          const callerIdAttr = ourNumber ? ` callerId="${ourNumber}"` : '';
          const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Pause length="2"/>
  <Dial timeout="20"${callerIdAttr} action="/voice/forward-status?queueName=${encodeURIComponent(queueName)}&amp;portalId=${portalId || ''}">
    <Number url="${whisperUrl}" method="POST">${sanitizedNumber}</Number>
  </Dial>
</Response>`;
          console.log(`[Dial Fallback] Returning TwiML with whisper, caller ID: ${ourNumber || 'default'}`);
          res.type('text/xml');
          res.send(twiml);
          return;
        }
        
        // Alerts disabled - forward without SMS or whisper, but still show our number as caller ID
        const callerIdAttrNoAlert = ourNumber ? ` callerId="${ourNumber}"` : '';
        console.log(`[Dial Fallback] Forwarding to ${sanitizedNumber} without alerts (disabled by user), caller ID: ${ourNumber || 'default'}`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="20"${callerIdAttrNoAlert} action="/voice/forward-status?queueName=${encodeURIComponent(queueName)}&amp;portalId=${portalId || ''}">
    <Number>${sanitizedNumber}</Number>
  </Dial>
</Response>`);
        return;
      }
      
      // No forwarding number - go directly to voicemail (skip team queue for faster response)
      console.log(`[Dial Fallback] SIP ${DialCallStatus} - No forwarding configured, routing directly to voicemail`);
      
      // Get portal info for voicemail
      let portalName = 'our team';
      let organizationId = '';
      if (portalId && typeof portalId === 'string') {
        // Use getPortalById for Twilio webhooks (doesn't require organizationId)
        const portal = await storage.getPortalById(portalId);
        if (portal) {
          portalName = portal.name;
          organizationId = portal.organizationId || '';
        }
      }
      
      // Load voicemail settings for this portal
      let settings = null;
      if (portalId && typeof portalId === 'string') {
        settings = await storage.getVoicemailSettings(portalId);
      }
      
      // Check if voicemail is enabled
      const voicemailEnabled = settings?.voicemailEnabled ?? true;
      if (!voicemailEnabled) {
        console.log(`[Dial Fallback] Voicemail disabled for portal ${portalId}`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Sorry, no one is available to take your call. Please try again later.</Say>
  <Hangup/>
</Response>`);
        return;
      }
      
      // Get voicemail settings with defaults
      const defaultGreeting = 'Sorry we missed your call. Please leave your name, number, and a brief message after the tone, and we will get back to you as soon as possible.';
      const greetingText = settings?.greetingTtsText || defaultGreeting;
      const greetingVoice = settings?.greetingVoice || 'Polly.Joanna';
      const maxRecordingSeconds = settings?.maxRecordingSeconds ?? 180;
      const transcriptionEnabled = settings?.transcriptionEnabled ?? false;
      
      // Build recording callback URL
      const recordingCallbackUrl = `/voice/voicemail-recording?portalId=${portalId || ''}&amp;organizationId=${organizationId || ''}&amp;callerNumber=${encodeURIComponent(From || '')}&amp;toNumber=${encodeURIComponent(To || '')}`;
      
      console.log(`[Dial Fallback] Playing voicemail greeting for ${portalName}`);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Pause length="1"/>
  <Say voice="${greetingVoice}">${greetingText}</Say>
  <Record 
    maxLength="${maxRecordingSeconds}" 
    playBeep="true" 
    transcribe="${transcriptionEnabled}" 
    timeout="5"
    finishOnKey="#"
    action="${recordingCallbackUrl}"
    recordingStatusCallback="${recordingCallbackUrl}"
    recordingStatusCallbackMethod="POST"
  />
  <Say voice="${greetingVoice}">Thank you for your message. Goodbye.</Say>
  <Hangup/>
</Response>`);
    } catch (error) {
      console.error('Error in dial fallback:', error);
      // On error, go directly to voicemail with default greeting
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Pause length="1"/>
  <Say voice="Polly.Joanna">Sorry we missed your call. Please leave your name, number, and a brief message after the tone, and we will get back to you as soon as possible.</Say>
  <Record maxLength="180" playBeep="true" timeout="5" finishOnKey="#" action="/voice/voicemail-recording"/>
  <Say voice="Polly.Joanna">Thank you for your message. Goodbye.</Say>
  <Hangup/>
</Response>`);
    }
  });

  // Handle forward status to prevent queue fallback after successful cell phone connection
  app.post("/voice/forward-status", async (req, res) => {
    try {
      const { DialCallStatus } = req.body;
      const { queueName, portalId } = req.query;
      
      console.log(`[Forward Status] Status: ${DialCallStatus}, Queue: ${queueName}, PortalId: ${portalId}`);
      
      // If cell phone answered, no need for queue fallback
      if (DialCallStatus === 'completed') {
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
        return;
      }
      
      // Cell phone failed - route to team queue as final fallback with voicemail action
      const safeName = queueName && typeof queueName === 'string' ? queueName : 'team-queue';
      
      // Get portal info for voicemail action
      let portalName = 'our team';
      let organizationId = '';
      if (portalId && typeof portalId === 'string') {
        // Use getPortalById for Twilio webhooks (doesn't require organizationId)
        const portal = await storage.getPortalById(portalId);
        if (portal) {
          portalName = portal.name;
          organizationId = portal.organizationId || '';
        }
      }
      
      console.log(`[Forward Status] Cell phone ${DialCallStatus} - Routing to queue ${safeName}`);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Routing to team queue.</Say>
  <Dial timeout="30" action="/voice/queue-fallback?portalId=${portalId || ''}&amp;portalName=${encodeURIComponent(portalName)}&amp;organizationId=${organizationId}">
    <Queue>${safeName}</Queue>
  </Dial>
</Response>`);
    } catch (error) {
      console.error('Error in forward status:', error);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Routing to team queue.</Say>
  <Dial timeout="30" action="/voice/queue-fallback?portalId=&amp;portalName=our%20team&amp;organizationId=">
    <Queue>team-queue</Queue>
  </Dial>
</Response>`);
    }
  });

  // Whisper announcement endpoint - plays when forwarded call is answered
  // This lets the user know it's a work call before they start talking
  // Twilio's <Number url="..."> sends GET by default, so we support both GET and POST
  app.all("/voice/whisper", async (req, res) => {
    try {
      const { caller } = req.query;
      let callerDisplay = typeof caller === 'string' ? caller : '';
      
      console.log(`[Whisper] *** WHISPER ENDPOINT CALLED ***`);
      console.log(`[Whisper] Method: ${req.method}, Query:`, req.query);
      console.log(`[Whisper] Raw caller param: ${caller}`);
      
      // Helper to format phone numbers for natural speech
      // Converts +19165550142 to "9 1 6, 5 5 5, 0 1 4 2"
      const formatPhoneForSpeech = (phone: string): string => {
        // Remove + and country code (assume US +1)
        let digits = phone.replace(/\D/g, '');
        if (digits.startsWith('1') && digits.length === 11) {
          digits = digits.substring(1); // Remove country code
        }
        if (digits.length === 10) {
          // Format as "area code, prefix, line number" with digit spacing
          const area = digits.substring(0, 3).split('').join(' ');
          const prefix = digits.substring(3, 6).split('').join(' ');
          const line = digits.substring(6, 10).split('').join(' ');
          return `${area}, ${prefix}, ${line}`;
        }
        // Fallback: just space out all digits
        return digits.split('').join(' ');
      };
      
      // Check if callerDisplay looks like a phone number (starts with + or is all digits)
      const isPhoneNumber = callerDisplay.match(/^\+?\d[\d\s-]*$/);
      
      let announcement: string;
      if (!callerDisplay || callerDisplay === 'Unknown' || callerDisplay === 'Unknown caller') {
        announcement = 'You have a Nuage Call work call.';
      } else if (isPhoneNumber) {
        // Format phone number for speech
        const formattedPhone = formatPhoneForSpeech(callerDisplay);
        announcement = `You have a Nuage Call work call from ${formattedPhone}.`;
      } else {
        // It's a name - sanitize for XML and use directly
        const safeName = callerDisplay.replace(/[<>&"']/g, '');
        announcement = `You have a Nuage Call work call from ${safeName}.`;
      }
      
      console.log(`[Whisper] Announcement: ${announcement}`);
      
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="alice">${announcement}</Say>
</Response>`);
    } catch (error) {
      console.error('Error in whisper announcement:', error);
      // Always return valid TwiML even on error
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say voice="alice">You have a Nuage Call work call.</Say>
</Response>`);
    }
  });

  // Handle queue fallback when no one answers from the team queue - route to voicemail
  app.post("/voice/queue-fallback", async (req, res) => {
    try {
      const { DialCallStatus, CallSid, From, To } = req.body;
      const { portalId, portalName, organizationId, teamId } = req.query;
      
      console.log(`[Queue Fallback] Status: ${DialCallStatus}, PortalId: ${portalId}, TeamId: ${teamId}, CallSid: ${CallSid}`);
      
      // If dial was successful (someone answered from queue), no need for voicemail
      if (DialCallStatus === 'completed') {
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response></Response>`);
        return;
      }
      
      // Load voicemail settings for this portal/team
      let settings = null;
      if (portalId && typeof portalId === 'string') {
        settings = await storage.getVoicemailSettings(portalId, teamId as string | undefined);
      }
      
      // Check if voicemail is enabled
      const voicemailEnabled = settings?.voicemailEnabled ?? true;
      if (!voicemailEnabled) {
        console.log(`[Queue Fallback] Voicemail disabled for portal ${portalId}`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Sorry, no one is available to take your call. Please try again later.</Say>
  <Hangup/>
</Response>`);
        return;
      }
      
      // Get settings values with defaults - use a clear, professional greeting
      const defaultGreeting = 'Sorry we missed your call. Please leave your name, number, and a brief message after the tone, and we will get back to you as soon as possible.';
      const greetingText = settings?.greetingTtsText || defaultGreeting;
      const greetingVoice = settings?.greetingVoice || 'Polly.Joanna';
      const maxRecordingSeconds = settings?.maxRecordingSeconds ?? 180;
      const transcriptionEnabled = settings?.transcriptionEnabled ?? false;
      
      // Queue call failed (no-answer, busy, failed) - route to voicemail
      const decodedPortalName = portalName && typeof portalName === 'string' 
        ? decodeURIComponent(portalName) 
        : 'our team';
      
      console.log(`[Queue Fallback] Queue ${DialCallStatus} - Routing to voicemail for ${decodedPortalName}`);
      console.log(`[Queue Fallback] Settings: maxLength=${maxRecordingSeconds}, voice=${greetingVoice}, transcribe=${transcriptionEnabled}`);
      
      // Build the recording callback URL with all context needed to store the voicemail
      // Use &amp; for XML attribute encoding
      const recordingCallbackUrl = `/voice/voicemail-recording?portalId=${portalId || ''}&amp;organizationId=${organizationId || ''}&amp;callerNumber=${encodeURIComponent(From || '')}&amp;toNumber=${encodeURIComponent(To || '')}&amp;teamId=${teamId || ''}`;
      
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Pause length="1"/>
  <Say voice="${greetingVoice}">${greetingText}</Say>
  <Record 
    maxLength="${maxRecordingSeconds}" 
    playBeep="true" 
    transcribe="${transcriptionEnabled}" 
    timeout="5"
    finishOnKey="#"
    action="${recordingCallbackUrl}"
    recordingStatusCallback="${recordingCallbackUrl}"
    recordingStatusCallbackMethod="POST"
  />
  <Say voice="${greetingVoice}">Thank you for your message. Goodbye.</Say>
  <Hangup/>
</Response>`);
    } catch (error) {
      console.error('Error in queue fallback:', error);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Sorry, we are unable to take your call right now. Please try again later.</Say>
  <Hangup/>
</Response>`);
    }
  });

  // Handle voicemail recording callback - store the voicemail in the database
  app.post("/voice/voicemail-recording", async (req, res) => {
    try {
      const { 
        RecordingSid, 
        RecordingUrl, 
        RecordingDuration, 
        RecordingStatus,
        CallSid,
        TranscriptionText,
        TranscriptionStatus,
        TranscriptionSid,
        From,
        To
      } = req.body;
      const { portalId, organizationId, callerNumber, teamId, toNumber: queryToNumber } = req.query;
      
      console.log(`[Voicemail Recording] RecordingSid: ${RecordingSid}, Status: ${RecordingStatus}, Duration: ${RecordingDuration}`);
      
      // Only process completed recordings
      if (RecordingStatus && RecordingStatus !== 'completed') {
        console.log(`[Voicemail Recording] Ignoring non-completed status: ${RecordingStatus}`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
        return;
      }
      
      // Skip if no recording URL (happens when caller hangs up immediately)
      if (!RecordingUrl) {
        console.log(`[Voicemail Recording] No recording URL provided`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
        return;
      }
      
      // Check for duplicate (idempotency)
      const existingVoicemail = await storage.getVoicemailByRecordingSid(RecordingSid);
      if (existingVoicemail) {
        console.log(`[Voicemail Recording] Duplicate recording callback ignored: ${RecordingSid}`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
        return;
      }
      
      // Get caller number from query param (passed from queue fallback) or from Twilio body
      const decodedCallerNumber = callerNumber && typeof callerNumber === 'string' 
        ? decodeURIComponent(callerNumber) 
        : From || 'Unknown';
      
      // Get the "to" number from Twilio body or query param
      const toNumberValue = To || (queryToNumber && typeof queryToNumber === 'string' 
        ? decodeURIComponent(queryToNumber) 
        : 'Unknown');
      
      // organizationId is required - if not provided, we can't save the voicemail
      const orgId = organizationId && typeof organizationId === 'string' ? organizationId : null;
      if (!orgId) {
        console.error(`[Voicemail Recording] Missing organizationId - cannot save voicemail: ${RecordingSid}`);
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
        return;
      }
      
      // Map Twilio transcription status to our enum
      let transcriptionStatusValue: 'pending' | 'in_progress' | 'completed' | 'failed' | 'disabled' = 'disabled';
      if (TranscriptionStatus) {
        const statusMap: Record<string, typeof transcriptionStatusValue> = {
          'in-progress': 'in_progress',
          'completed': 'completed',
          'failed': 'failed',
        };
        transcriptionStatusValue = statusMap[TranscriptionStatus] || 'pending';
      }
      
      console.log(`[Voicemail Recording] Saving voicemail: from=${decodedCallerNumber}, to=${toNumberValue}, org=${orgId}, teamId=${teamId}`);
      
      // Look up voicemail box to route to based on teamId or voicemailBoxId query param
      let voicemailBoxId: string | null = null;
      const { voicemailBoxId: queryVoicemailBoxId } = req.query;
      
      if (queryVoicemailBoxId && typeof queryVoicemailBoxId === 'string') {
        // Direct voicemail box ID was passed (from IVR)
        voicemailBoxId = queryVoicemailBoxId;
        console.log(`[Voicemail Recording] Using voicemailBoxId from query: ${voicemailBoxId}`);
      } else if (teamId && typeof teamId === 'string') {
        // Try to find a voicemail box for this team
        const teamBoxes = await storage.getVoicemailBoxes(orgId, 'team');
        const teamBox = teamBoxes.find(box => box.teamId === teamId);
        if (teamBox) {
          voicemailBoxId = teamBox.id;
          console.log(`[Voicemail Recording] Found team voicemail box: ${teamBox.name} (${voicemailBoxId})`);
        }
      }
      
      // Store the voicemail with transcription info
      // Note: callSid is NOT a column in the voicemails table
      const voicemail = await storage.createVoicemail({
        recordingSid: RecordingSid,
        recordingUrl: RecordingUrl,
        transcription: TranscriptionText || null,
        transcriptionStatus: transcriptionStatusValue,
        transcriptionSid: TranscriptionSid || null,
        durationSeconds: RecordingDuration ? parseInt(RecordingDuration, 10) : null,
        fromNumber: decodedCallerNumber,
        toNumber: toNumberValue,
        portalId: portalId && typeof portalId === 'string' ? portalId : null,
        organizationId: orgId,
        voicemailBoxId: voicemailBoxId,
      });
      
      console.log(`[Voicemail Recording] Voicemail stored successfully: ${voicemail.id}`);
      
      // Send email notifications if enabled
      if (portalId && typeof portalId === 'string') {
        try {
          const settings = await storage.getVoicemailSettings(portalId, teamId as string | undefined);
          if (settings?.emailNotificationsEnabled && settings?.notificationRecipientEmails?.length) {
            const { emailService } = await import('./email-service');
            
            // Get portal name for email
            const portal = await storage.getPortal(portalId, organizationId as string);
            const portalName = portal?.name || 'Unknown Portal';
            
            // Format duration
            const durationSeconds = RecordingDuration ? parseInt(RecordingDuration, 10) : 0;
            const durationFormatted = `${Math.floor(durationSeconds / 60)}:${(durationSeconds % 60).toString().padStart(2, '0')}`;
            
            // Send email to each recipient
            for (const email of settings.notificationRecipientEmails) {
              await emailService.sendEmail({
                to: email,
                subject: `New Voicemail from ${decodedCallerNumber || 'Unknown'}`,
                html: `
                  <h2>New Voicemail Received</h2>
                  <p>A new voicemail has been received for <strong>${portalName}</strong>.</p>
                  <table style="border-collapse: collapse; margin: 20px 0;">
                    <tr>
                      <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">From:</td>
                      <td style="padding: 8px; border: 1px solid #ddd;">${decodedCallerNumber || 'Unknown'}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Duration:</td>
                      <td style="padding: 8px; border: 1px solid #ddd;">${durationFormatted}</td>
                    </tr>
                    <tr>
                      <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Date:</td>
                      <td style="padding: 8px; border: 1px solid #ddd;">${new Date().toLocaleString()}</td>
                    </tr>
                    ${TranscriptionText ? `
                    <tr>
                      <td style="padding: 8px; border: 1px solid #ddd; font-weight: bold;">Transcription:</td>
                      <td style="padding: 8px; border: 1px solid #ddd;">${TranscriptionText}</td>
                    </tr>
                    ` : ''}
                  </table>
                  <p>Log in to the Nuage Call dashboard to listen to this voicemail.</p>
                `,
              });
            }
            
            // Update voicemail with notifiedAt timestamp
            await storage.updateVoicemail(voicemail.id, {
              notifiedAt: new Date(),
            });
            
            console.log(`[Voicemail Recording] Email notifications sent to ${settings.notificationRecipientEmails.length} recipients`);
          }
        } catch (emailError) {
          console.error('[Voicemail Recording] Failed to send email notifications:', emailError);
          // Don't fail the voicemail callback if email fails
        }
      }
      
      // Thank the caller and hang up
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Thank you for your message. Goodbye.</Say>
  <Hangup/>
</Response>`);
    } catch (error) {
      console.error('Error in voicemail recording callback:', error);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?><Response><Hangup/></Response>`);
    }
  });

  app.post("/voice/status", async (req, res) => {
    try {
      const { CallSid, CallStatus, CallDuration, RecordingUrl } = req.body;

      const existingEvent = await storage.getCallEventByCallSid(CallSid);

      if (existingEvent) {
        const duration = parseInt(CallDuration || '0');
        const statusMap: Record<string, any> = {
          'completed': 'completed',
          'busy': 'busy',
          'no-answer': 'no_answer',
          'canceled': 'missed',
          'failed': 'missed',
        };
        
        const mappedStatus = statusMap[CallStatus] || 'completed';
        
        await storage.updateCallEvent(existingEvent.id, existingEvent.organizationId, {
          status: mappedStatus,
          duration: duration,
          durationSeconds: duration,
          recordingUrl: RecordingUrl || existingEvent.recordingUrl,
        });

        if (CallStatus === 'completed' && existingEvent.portalId && duration > 0) {
          const billingConfig = await storage.getBillingConfig();
          const costPerMinute = parseFloat(billingConfig.voiceRate);
          const durationMinutes = duration / 60;
          const twilioBaseCost = durationMinutes * costPerMinute;

          await storage.createUsageLog({
            organizationId: existingEvent.organizationId,
            portalId: existingEvent.portalId,
            eventType: 'VOICE_IN',
            twilioSid: CallSid,
            durationSeconds: duration,
            segments: 0,
            twilioCost: twilioBaseCost.toString(),
            billableUsageCost: twilioBaseCost.toString(),
          });

          if (existingEvent.hubspotEngagementId && existingEvent.portalId) {
            // Call ran through HubSpot's calling widget: HubSpot already created
            // the engagement, so fill in the outcome instead of logging a duplicate.
            const widgetPortal = await storage.getPortal(existingEvent.portalId, existingEvent.organizationId);
            if (widgetPortal?.accessToken) {
              try {
                await hubspotService.updateCallEngagement(widgetPortal, existingEvent.hubspotEngagementId, {
                  duration,
                  fromNumber: existingEvent.fromNumber,
                  toNumber: existingEvent.toNumber,
                  recordingUrl: RecordingUrl || existingEvent.recordingUrl || undefined,
                  status: CallStatus,
                });
              } catch (error: any) {
                console.error('[Call Status] Failed to update widget engagement:', error.message);
              }
            }
          } else {
          // Cross-portal HubSpot call logging - log to ALL portals where the contact exists
          const phoneToSearch = existingEvent.direction === 'inbound' 
            ? existingEvent.fromNumber 
            : existingEvent.toNumber;
          const ourNumber = existingEvent.direction === 'inbound'
            ? existingEvent.toNumber
            : existingEvent.fromNumber;
          
          const callLoggedPortals: string[] = [];
          const hubspotDirection = existingEvent.direction === 'inbound' ? 'INBOUND' : 'OUTBOUND';
          
          // First try the portal from the event
          const portal = await storage.getPortal(existingEvent.portalId, existingEvent.organizationId);
          if (portal && portal.accessToken) {
            try {
              const contact = await hubspotService.searchContactByPhone(portal, phoneToSearch);
              if (contact) {
                await hubspotService.createCallEngagement(portal, contact.id, {
                  duration,
                  fromNumber: existingEvent.fromNumber,
                  toNumber: existingEvent.toNumber,
                  recordingUrl: RecordingUrl,
                  status: CallStatus,
                  direction: hubspotDirection,
                });
                callLoggedPortals.push(portal.name);
                console.log(`[Call Status] Logged to HubSpot portal: ${portal.name}`);
              }
            } catch (error: any) {
              console.error('Error searching/logging call to portal:', error.message);
              await storage.createFailedEvent({
                organizationId: portal.organizationId,
                eventType: 'CALL_ENGAGEMENT',
                portalId: portal.id,
                payload: JSON.stringify({ phoneToSearch, callSid: CallSid }),
                errorMessage: error.message,
                nextRetryAt: new Date(Date.now() + 2 * 60 * 1000),
              });
            }
          }
          
          // ALWAYS search ALL portals across ALL orgs - contact may exist in multiple CRMs
          const allCallOrgs = await orgsForHubSpotFanout(existingEvent.organizationId);
          
          for (const callOrg of allCallOrgs) {
            const orgPortals = await storage.getPortals(callOrg.id);
            for (const otherPortal of orgPortals) {
              if (portal && otherPortal.id === portal.id) continue;
              if (!otherPortal.accessToken) continue;
              
              try {
                const contact = await hubspotService.searchContactByPhone(otherPortal, phoneToSearch);
                if (contact) {
                  await hubspotService.createCallEngagement(otherPortal, contact.id, {
                    duration,
                    fromNumber: existingEvent.fromNumber,
                    toNumber: existingEvent.toNumber,
                    recordingUrl: RecordingUrl,
                    status: CallStatus,
                    direction: hubspotDirection,
                  });
                  callLoggedPortals.push(otherPortal.name);
                  console.log(`[Call Status] Logged to HubSpot portal: ${otherPortal.name} (cross-org)`);
                }
              } catch (error: any) {
                console.error(`Error searching portal ${otherPortal.name}:`, error.message);
              }
            }
          }
          
          if (callLoggedPortals.length === 0) {
            console.log(`[Call Status] Contact not found in any connected HubSpot portal for: ${phoneToSearch}`);
          } else {
            console.log(`[Call Status] Logged to ${callLoggedPortals.length} portal(s): ${callLoggedPortals.join(', ')}`);
          }
          }
        }
      }

      res.sendStatus(200);
    } catch (error) {
      console.error('Error handling call status:', error);
      res.sendStatus(200);
    }
  });

  app.post("/voice/recording", async (req, res) => {
    try {
      const { CallSid, RecordingUrl } = req.body;
      
      const existingEvent = await storage.getCallEventByCallSid(CallSid);
      if (existingEvent) {
        await storage.updateCallEvent(existingEvent.id, existingEvent.organizationId, {
          recordingUrl: RecordingUrl,
        });
      }
      
      res.sendStatus(200);
    } catch (error) {
      console.error('Error handling recording:', error);
      res.sendStatus(200);
    }
  });

  app.post("/sms/inbound", async (req, res) => {
    try {
      const { From, To, Body, MessageSid, NumMedia } = req.body;

      // Check if this is a relay reply from a user's personal phone
      const isRelay = await smsRelayService.isRelayReply(From, To);
      if (isRelay) {
        console.log(`[SMS Inbound] Detected relay reply from ${From} to ${To}`);
        const relayResult = await smsRelayService.handleRelayReply({
          fromNumber: From,
          toNumber: To,
          messageBody: Body || '',
        });
        
        if (relayResult.success && relayResult.organizationId && relayResult.conversationId) {
          // Log the outbound message in the conversation
          await storage.createMessage({
            conversationId: relayResult.conversationId,
            organizationId: relayResult.organizationId,
            messageSid: relayResult.messageSid || MessageSid,
            direction: 'outbound',
            fromNumber: relayResult.ourNumber!,
            toNumber: relayResult.contactPhone!,
            body: Body || '',
            status: 'sent',
            userId: null,
            portalId: null,
            numMedia: 0,
          });
          
          // Log usage
          const billingConfig = await storage.getBillingConfig();
          const smsRate = parseFloat(billingConfig.smsRate);
          await storage.createUsageLog({
            organizationId: relayResult.organizationId,
            portalId: null,
            eventType: 'SMS_OUT',
            twilioSid: relayResult.messageSid || MessageSid,
            durationSeconds: 0,
            segments: 1,
            twilioCost: smsRate.toString(),
            billableUsageCost: smsRate.toString(),
          });
          
          console.log(`[SMS Relay] Successfully relayed message to ${relayResult.contactPhone}`);
        }
        
        res.type('text/xml');
        res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
        return;
      }

      const context = await routingService.determineRoutingContext(From, To);

      // The sms_events table has a foreign key to the old users table
      // If assignedUser comes from new auth system (UUID format), set to null
      let smsEventUserId: string | null = null;
      if (context.assignedUser?.id) {
        // Check if it looks like an old-style numeric ID (not a UUID)
        const isOldStyleId = /^\d+$/.test(context.assignedUser.id);
        if (isOldStyleId) {
          smsEventUserId = context.assignedUser.id;
        }
      }

      const smsEvent = await storage.createSmsEvent({
        messageSid: MessageSid,
        direction: 'inbound',
        fromNumber: From,
        toNumber: To,
        messageBody: Body || '',
        portalId: context.portal?.id || null,
        userId: smsEventUserId,
        organizationId: context.organizationId!,
        status: 'received',
      });

      // Create conversation with ourNumber (To) for proper isolation per rep/number
      const conversation = await storage.getOrCreateConversation(From, context.organizationId!, To, context.portal?.id);

      const message = await storage.createMessage({
        conversationId: conversation.id,
        organizationId: context.organizationId!,
        messageSid: MessageSid,
        direction: 'inbound',
        fromNumber: From,
        toNumber: To,
        body: Body || '',
        status: 'delivered',
        userId: smsEventUserId,
        portalId: context.portal?.id || null,
        numMedia: parseInt(NumMedia || '0'),
      });

      const numMediaInt = parseInt(NumMedia || '0');
      if (numMediaInt > 0) {
        for (let i = 0; i < numMediaInt; i++) {
          const mediaUrl = req.body[`MediaUrl${i}`];
          const contentType = req.body[`MediaContentType${i}`];
          
          if (mediaUrl) {
            await storage.createMessageMedia({
              messageId: message.id,
              contentType: contentType || 'image/jpeg',
              url: mediaUrl,
            });
          }
        }
      }

      // Log inbound SMS to ALL portals where the contact exists across ALL organizations
      // This ensures contacts in both Acme and Globex get logged in both CRMs
      // regardless of which org's phone number received the SMS
      const inboundLoggedPortals: string[] = [];
      
      // Get ALL organizations and ALL portals in the system for cross-portal search
      const allOrganizations = await orgsForHubSpotFanout(context.organizationId);
      
      // Collect all portals from ALL orgs (not just number-assigned orgs)
      const allPortalsToSearch: Array<{ portal: any; orgId: string }> = [];
      
      // Add the routing context portal first (if available)
      if (context.portal && context.portal.accessToken) {
        allPortalsToSearch.push({ portal: context.portal, orgId: context.organizationId! });
      }
      
      // Add portals from ALL orgs
      for (const org of allOrganizations) {
        const orgPortals = await storage.getPortals(org.id);
        for (const p of orgPortals) {
          if (p.accessToken && (!context.portal || p.id !== context.portal.id)) {
            allPortalsToSearch.push({ portal: p, orgId: org.id });
          }
        }
      }
      
      console.log(`[SMS Inbound] Cross-portal search: ${allPortalsToSearch.length} portals from ${allOrganizations.length} orgs`);
      
      for (const { portal: searchPortal } of allPortalsToSearch) {
        try {
          let contact = null;
          
          // For the primary portal, try to use existing contact ID first
          if (searchPortal.id === context.portal?.id && conversation.hubspotContactId) {
            console.log(`[SMS Inbound] Using existing HubSpot contact ID: ${conversation.hubspotContactId} for ${searchPortal.name}`);
            contact = { id: conversation.hubspotContactId, properties: {} };
          } else {
            contact = await hubspotService.searchContactByPhone(searchPortal, From);
          }
          
          if (contact) {
            const firstName = contact.properties?.firstname || '';
            const lastName = contact.properties?.lastname || '';
            const contactName = `${firstName} ${lastName}`.trim() || contact.properties?.email || undefined;
            
            // Update conversation with contact info from whichever portal first provides it.
            // Previously restricted to the primary portal only, which meant contacts found
            // in secondary portals never had their name saved to the conversation.
            const updates: any = {};
            if (!conversation.hubspotContactId && contact.id) {
              updates.hubspotContactId = contact.id;
            }
            if (!conversation.contactName && contactName) {
              updates.contactName = contactName;
            }
            if (Object.keys(updates).length > 0) {
              await storage.updateConversation(conversation.id, context.organizationId!, updates);
              // Keep local copy in sync so subsequent loop iterations see the updated values
              if (updates.contactName) conversation.contactName = updates.contactName;
              if (updates.hubspotContactId) conversation.hubspotContactId = updates.hubspotContactId;
            }
            
            await hubspotService.createSmsNote(searchPortal, contact.id, {
              body: Body || '',
              fromNumber: From,
              toNumber: To,
              direction: 'INBOUND',
            });
            inboundLoggedPortals.push(searchPortal.name);
            console.log(`[SMS Inbound] Logged to HubSpot portal: ${searchPortal.name}`);
          }
        } catch (error: any) {
          console.error(`[SMS Inbound] Error logging to portal ${searchPortal.name}:`, error.message);
          await storage.createFailedEvent({
            organizationId: searchPortal.organizationId,
            eventType: 'SMS_NOTE',
            portalId: searchPortal.id,
            payload: JSON.stringify({
              smsData: {
                body: Body || '',
                fromNumber: From,
                toNumber: To,
                direction: 'INBOUND',
              }
            }),
            errorMessage: error.message,
            nextRetryAt: new Date(Date.now() + 2 * 60 * 1000),
          });
        }
      }
      
      if (inboundLoggedPortals.length === 0) {
        console.log(`[SMS Inbound] Contact not found in any connected HubSpot portal for number: ${From}`);
      } else {
        console.log(`[SMS Inbound] Logged to ${inboundLoggedPortals.length} portal(s): ${inboundLoggedPortals.join(', ')}`);
      }

      if (context.portal && context.organizationId) {
        const billingConfig = await storage.getBillingConfig();
        const smsRate = parseFloat(billingConfig.smsRate);

        await storage.createUsageLog({
          organizationId: context.organizationId,
          portalId: context.portal.id,
          eventType: 'SMS_IN',
          twilioSid: MessageSid,
          durationSeconds: 0,
          segments: 1,
          twilioCost: smsRate.toString(),
          billableUsageCost: smsRate.toString(),
        });
      }

      // Send push notification to assigned user
      if (context.assignedMembership?.authUserId) {
        try {
          const contactName = conversation.contactName || undefined;
          await pushService.sendSmsNotification(
            context.assignedMembership.authUserId,
            From,
            Body || 'New message',
            contactName
          );
        } catch (pushError) {
          console.error('[SMS Inbound] Failed to send push notification:', pushError);
        }
      }

      // Forward SMS to the phone number owner's personal phone if enabled
      // Always use the number assignment's membership (not HubSpot contact owner)
      // This ensures the sales rep who owns the work number gets all SMS to that number
      const numberOwnerMembershipId = context.numberAssignment?.membershipId;
      if (numberOwnerMembershipId) {
        console.log('[SMS Forward] Using number owner membership:', numberOwnerMembershipId);
        try {
          const smsSettings = await storage.getSmsForwardingSettings(numberOwnerMembershipId);
          console.log('[SMS Forward] Settings:', { enabled: smsSettings.enabled, number: smsSettings.number });
          if (smsSettings.enabled && smsSettings.number) {
            console.log('[SMS Forward] Forwarding SMS from', From, 'to number owner at', smsSettings.number);
            await smsRelayService.forwardSmsToUser({
              fromNumber: From,
              toNumber: To,
              messageBody: Body || '',
              membershipId: numberOwnerMembershipId,
              forwardToNumber: smsSettings.number,
              conversationId: conversation.id,
              organizationId: context.organizationId!,
              portalId: context.portal?.id,
            });
            console.log('[SMS Forward] Successfully forwarded SMS to number owner');
          } else {
            console.log('[SMS Forward] Forwarding not enabled or no number configured for number owner');
          }
        } catch (forwardError) {
          console.error('[SMS Inbound] Failed to forward SMS to number owner:', forwardError);
        }
      } else if (context.numberAssignment?.isTeamNumber) {
        console.log('[SMS Forward] Team number - no individual owner to forward to');
      } else {
        console.log('[SMS Forward] No membership assigned to this phone number');
      }

      res.type('text/xml');
      res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    } catch (error) {
      console.error('Error handling inbound SMS:', error);
      res.type('text/xml');
      res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    }
  });

  // Alias for Twilio webhook URL (configured in twilio-service.ts)
  app.post("/api/twilio/sms", async (req, res) => {
    try {
      const { From, To, Body, MessageSid, NumMedia } = req.body;

      console.log('[SMS Inbound] Received via /api/twilio/sms:', { From, To, MessageSid });

      // Check if this is a relay reply from a user's personal phone
      const isRelay = await smsRelayService.isRelayReply(From, To);
      if (isRelay) {
        console.log(`[SMS Inbound] Detected relay reply from ${From} to ${To}`);
        const relayResult = await smsRelayService.handleRelayReply({
          fromNumber: From,
          toNumber: To,
          messageBody: Body || '',
        });
        
        if (relayResult.success && relayResult.organizationId && relayResult.conversationId) {
          await storage.createMessage({
            conversationId: relayResult.conversationId,
            organizationId: relayResult.organizationId,
            messageSid: relayResult.messageSid || MessageSid,
            direction: 'outbound',
            fromNumber: relayResult.ourNumber!,
            toNumber: relayResult.contactPhone!,
            body: Body || '',
            status: 'sent',
            userId: null,
            portalId: null,
            numMedia: 0,
          });
          
          const billingConfig = await storage.getBillingConfig();
          const smsRate = parseFloat(billingConfig.smsRate);
          await storage.createUsageLog({
            organizationId: relayResult.organizationId,
            portalId: null,
            eventType: 'SMS_OUT',
            twilioSid: relayResult.messageSid || MessageSid,
            durationSeconds: 0,
            segments: 1,
            twilioCost: smsRate.toString(),
            billableUsageCost: smsRate.toString(),
          });
          
          console.log(`[SMS Relay] Successfully relayed message to ${relayResult.contactPhone}`);
        }
        
        res.type('text/xml');
        res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
        return;
      }

      const context = await routingService.determineRoutingContext(From, To);

      // The sms_events table has a foreign key to the old users table
      // If assignedUser comes from new auth system (UUID format), set to null
      let smsEventUserId: string | null = null;
      if (context.assignedUser?.id) {
        // Check if it looks like an old-style numeric ID (not a UUID)
        const isOldStyleId = /^\d+$/.test(context.assignedUser.id);
        if (isOldStyleId) {
          smsEventUserId = context.assignedUser.id;
        }
      }

      const smsEvent = await storage.createSmsEvent({
        messageSid: MessageSid,
        direction: 'inbound',
        fromNumber: From,
        toNumber: To,
        messageBody: Body || '',
        portalId: context.portal?.id || null,
        userId: smsEventUserId,
        organizationId: context.organizationId!,
        status: 'received',
      });

      // Create conversation with ourNumber (To) for proper isolation per rep/number
      const conversation = await storage.getOrCreateConversation(From, context.organizationId!, To, context.portal?.id);

      const message = await storage.createMessage({
        conversationId: conversation.id,
        organizationId: context.organizationId!,
        messageSid: MessageSid,
        direction: 'inbound',
        fromNumber: From,
        toNumber: To,
        body: Body || '',
        status: 'delivered',
        userId: smsEventUserId,
        portalId: context.portal?.id || null,
        numMedia: parseInt(NumMedia || '0'),
      });

      const numMediaInt = parseInt(NumMedia || '0');
      if (numMediaInt > 0) {
        for (let i = 0; i < numMediaInt; i++) {
          const mediaUrl = req.body[`MediaUrl${i}`];
          const contentType = req.body[`MediaContentType${i}`];
          
          if (mediaUrl) {
            await storage.createMessageMedia({
              messageId: message.id,
              contentType: contentType || 'image/jpeg',
              url: mediaUrl,
            });
          }
        }
      }

      let contactName: string | undefined;
      let contactId: string | undefined;
      
      // Log inbound SMS to ALL portals where the contact exists across ALL organizations
      const inboundLoggedPortals2: string[] = [];
      
      // Get ALL organizations for cross-portal search (not just number-assigned orgs)
      const allOrganizations2 = await orgsForHubSpotFanout(context.organizationId);
      
      const allPortalsToSearch2: Array<{ portal: any; orgId: string }> = [];
      
      if (context.portal && context.portal.accessToken) {
        allPortalsToSearch2.push({ portal: context.portal, orgId: context.organizationId! });
      }
      
      for (const org of allOrganizations2) {
        const orgPortals = await storage.getPortals(org.id);
        for (const p of orgPortals) {
          if (p.accessToken && (!context.portal || p.id !== context.portal.id)) {
            allPortalsToSearch2.push({ portal: p, orgId: org.id });
          }
        }
      }
      
      console.log(`[SMS Inbound /api] Cross-portal search: ${allPortalsToSearch2.length} portals from ${allOrganizations2.length} orgs`);
      
      for (const { portal: searchPortal } of allPortalsToSearch2) {
        try {
          let contact = null;
          
          if (searchPortal.id === context.portal?.id && conversation.hubspotContactId) {
            contact = { id: conversation.hubspotContactId, properties: {} };
          } else {
            contact = await hubspotService.searchContactByPhone(searchPortal, From);
          }
          
          if (contact) {
            // Update contact name and ID whenever a matching contact is found in ANY portal,
            // not only when the portal matches context.portal (which may be null or mismatched).
            if (!contactId) {
              contactId = contact.id;
              const firstName = contact.properties?.firstname || '';
              const lastName = contact.properties?.lastname || '';
              contactName = `${firstName} ${lastName}`.trim() || contact.properties?.email || undefined;
              
              const updates2: any = {};
              if (!conversation.hubspotContactId) {
                updates2.hubspotContactId = contact.id;
              }
              if (!conversation.contactName && contactName) {
                updates2.contactName = contactName;
              }
              if (Object.keys(updates2).length > 0) {
                await storage.updateConversation(conversation.id, context.organizationId!, updates2);
              }
            }
            
            await hubspotService.createSmsNote(searchPortal, contact.id, {
              body: Body || '',
              fromNumber: From,
              toNumber: To,
              direction: 'INBOUND',
            });
            inboundLoggedPortals2.push(searchPortal.name);
            console.log(`[SMS Inbound /api/twilio/sms] Logged to HubSpot portal: ${searchPortal.name}`);
          }
        } catch (error: any) {
          console.error(`[SMS Inbound] Error logging to portal ${searchPortal.name}:`, error.message);
        }
      }
      
      if (inboundLoggedPortals2.length > 0) {
        console.log(`[SMS Inbound] Logged to ${inboundLoggedPortals2.length} portal(s): ${inboundLoggedPortals2.join(', ')}`);
      }

      // Send real-time notification via WebSocket
      if (context.organizationId) {
        wsNotificationService.notifyIncomingSms({
          fromNumber: From,
          toNumber: To,
          body: Body || '',
          messageSid: MessageSid,
          contactName,
          contactId,
          portalId: context.portal?.id,
          conversationId: conversation.id,
          timestamp: new Date().toISOString(),
        }, context.organizationId);
      }

      if (context.portal && context.organizationId) {
        const billingConfig = await storage.getBillingConfig();
        const smsRate = parseFloat(billingConfig.smsRate);

        await storage.createUsageLog({
          portalId: context.portal.id,
          organizationId: context.organizationId,
          eventType: 'SMS_IN',
          twilioSid: MessageSid,
          durationSeconds: 0,
          segments: 1,
          twilioCost: smsRate.toString(),
          billableUsageCost: smsRate.toString(),
        });
      }

      // Forward SMS to the phone number owner's personal phone if enabled
      // Always use the number assignment's membership (not HubSpot contact owner)
      const numberOwnerMembershipId = context.numberAssignment?.membershipId;
      if (numberOwnerMembershipId) {
        console.log('[SMS Forward] Using number owner membership:', numberOwnerMembershipId);
        try {
          const smsSettings = await storage.getSmsForwardingSettings(numberOwnerMembershipId);
          console.log('[SMS Forward] Settings:', { enabled: smsSettings.enabled, number: smsSettings.number });
          if (smsSettings.enabled && smsSettings.number) {
            console.log('[SMS Forward] Forwarding SMS from', From, 'to number owner at', smsSettings.number);
            await smsRelayService.forwardSmsToUser({
              fromNumber: From,
              toNumber: To,
              messageBody: Body || '',
              membershipId: numberOwnerMembershipId,
              forwardToNumber: smsSettings.number,
              conversationId: conversation.id,
              organizationId: context.organizationId!,
              portalId: context.portal?.id,
            });
            console.log('[SMS Forward] Successfully forwarded SMS to number owner');
          } else {
            console.log('[SMS Forward] Forwarding not enabled or no number configured for number owner');
          }
        } catch (forwardError) {
          console.error('[SMS Inbound] Failed to forward SMS to number owner:', forwardError);
        }
      } else if (context.numberAssignment?.isTeamNumber) {
        console.log('[SMS Forward] Team number - no individual owner to forward to');
      } else {
        console.log('[SMS Forward] No membership assigned to this phone number');
      }

      res.type('text/xml');
      res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    } catch (error) {
      console.error('Error handling inbound SMS via /api/twilio/sms:', error);
      res.type('text/xml');
      res.send('<?xml version="1.0" encoding="UTF-8"?><Response></Response>');
    }
  });

  app.post("/sms/status", async (req, res) => {
    try {
      const { MessageSid, MessageStatus } = req.body;
      
      const statusMap: Record<string, any> = {
        'queued': 'queued',
        'sending': 'sending',
        'sent': 'sent',
        'delivered': 'delivered',
        'undelivered': 'undelivered',
        'failed': 'failed',
      };

      const mappedStatus = statusMap[MessageStatus] || MessageStatus;
      const deliveredAt = MessageStatus === 'delivered' ? new Date() : undefined;

      // Update both messages table and sms_events table
      await Promise.all([
        storage.updateMessageStatus(MessageSid, mappedStatus, deliveredAt),
        storage.updateSmsEventStatus(MessageSid, mappedStatus),
      ]);
      
      res.sendStatus(200);
    } catch (error) {
      console.error('Error handling SMS status:', error);
      res.sendStatus(200);
    }
  });

  app.post("/api/sms/sync-missed", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { hoursBack = 24 } = req.body;
      
      const orgId = req.orgContext!.organizationId;
      
      const numbers = await storage.getNumberAssignments(orgId);
      const phoneNumbers = numbers.map((n: any) => n.phoneNumber);
      
      if (phoneNumbers.length === 0) {
        return res.json({ synced: 0, message: 'No phone numbers configured' });
      }

      const dateSentAfter = new Date(Date.now() - hoursBack * 60 * 60 * 1000);
      
      console.log(`[SMS Sync] Fetching messages from Twilio for ${phoneNumbers.length} numbers since ${dateSentAfter.toISOString()}`);
      
      const twilioMessages = await twilioService.getRecentInboundMessages(phoneNumbers, dateSentAfter, 200);
      
      console.log(`[SMS Sync] Found ${twilioMessages.length} messages from Twilio`);
      
      let synced = 0;
      let skipped = 0;
      
      for (const msg of twilioMessages) {
        const existing = await storage.getMessageBySid(msg.sid);
        if (existing) {
          skipped++;
          continue;
        }

        const assignment = numbers.find((n: any) => n.phoneNumber === msg.to);
        let portalId: string | null = null;
        
        if (assignment?.brand) {
          const portals = await storage.getPortals(orgId);
          const portal = portals.find((p: any) => p.name === assignment.brand);
          if (portal) {
            portalId = portal.id;
          }
        }

        // Use msg.to as ourNumber for proper conversation isolation
        const conversation = await storage.getOrCreateConversation(msg.from, orgId, msg.to, portalId || undefined);

        await storage.createMessage({
          conversationId: conversation.id,
          organizationId: orgId,
          messageSid: msg.sid,
          direction: 'inbound',
          fromNumber: msg.from,
          toNumber: msg.to,
          body: msg.body,
          status: 'delivered',
          userId: null,
          portalId,
          numMedia: parseInt(msg.numMedia || '0'),
          timestamp: msg.dateSent,
        });

        synced++;
        console.log(`[SMS Sync] Imported message ${msg.sid} from ${msg.from}`);
      }

      console.log(`[SMS Sync] Complete: ${synced} synced, ${skipped} already existed`);
      
      res.json({ 
        synced, 
        skipped, 
        total: twilioMessages.length,
        message: `Synced ${synced} missed messages` 
      });
    } catch (error: any) {
      console.error('Error syncing missed SMS:', error);
      res.status(500).json({ error: error.message || 'Failed to sync messages' });
    }
  });

  app.post("/api/sms/send", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      let { to, from, message, portalId, userId, mediaUrl } = req.body;

      if (!to || !from || !message) {
        return res.status(400).json({ error: 'Missing required fields: to, from, message' });
      }
      
      // Validate mediaUrl if provided
      if (mediaUrl !== undefined && mediaUrl !== null) {
        if (!Array.isArray(mediaUrl)) {
          return res.status(400).json({ error: 'mediaUrl must be an array' });
        }
        if (mediaUrl.length > 0 && !mediaUrl.every((url: any) => typeof url === 'string' && url.startsWith('http'))) {
          return res.status(400).json({ error: 'All mediaUrl entries must be valid HTTP(S) URLs' });
        }
      }

      // Normalize portalId (treat "none" as null)
      if (portalId === 'none' || portalId === '') {
        portalId = null;
      }

      // Authorization: validate `from` number exists.
      // For salespersons in multiple orgs, search across ALL their orgs so they can
      // reply from a number that belongs to a different org than the one currently active.
      const isAdmin = req.orgContext!.role === 'admin' || req.orgContext!.role === 'platform_admin';
      const authUserId = getUserId(req);

      let assignment: any = null;
      let assignmentOrgId: string = req.orgContext!.organizationId;
      let salespersonMemberships: any[] = [];

      if (isAdmin) {
        const numbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
        assignment = numbers.find((n: any) => n.phoneNumber === from);
      } else {
        // Salesperson: prefer the active org (so storage lands in the right place),
        // but fall back to any of their orgs if the number only exists elsewhere.
        salespersonMemberships = await storage.getUserMemberships(authUserId);

        // Try active org first
        const activeOrgNumbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
        assignment = activeOrgNumbers.find((n: any) => n.phoneNumber === from) || null;

        if (!assignment) {
          // Number isn't in active org — search other orgs
          for (const membership of salespersonMemberships) {
            if (!membership.organizationId || membership.organizationId === req.orgContext!.organizationId) continue;
            const orgNumbers = await storage.getNumberAssignments(membership.organizationId);
            const found = orgNumbers.find((n: any) => n.phoneNumber === from);
            if (found) {
              assignment = found;
              assignmentOrgId = membership.organizationId;
              break;
            }
          }
        }
      }

      if (!assignment) {
        return res.status(403).json({ error: 'Unauthorized: from number not found in system' });
      }

      const sendUsage = await checkUsageAllowed(assignmentOrgId, 'sms_out');
      if (!sendUsage.allowed) {
        return res.status(402).json({ error: sendUsage.reason });
      }

      // Role-based number access: salespeople can only use their OWN assigned numbers
      if (!isAdmin) {
        // Check that assignment.membershipId belongs to one of the user's memberships
        // (across any org — not just the currently active one)
        const assignmentMembershipId = assignment.membershipId ? String(assignment.membershipId) : null;
        const isOwnNumber = assignmentMembershipId
          ? salespersonMemberships.some(m => m.id === assignmentMembershipId)
          : false;
        if (!isOwnNumber) {
          return res.status(403).json({ error: 'You are not authorized to use this number' });
        }

        // Must have a CRM mapping in the org this number belongs to
        const hasCrmMapping = await storage.hasAnyCrmMapping(authUserId, req.orgContext!.membershipId, assignmentOrgId);
        if (!hasCrmMapping) {
          return res.status(403).json({ error: 'You must be mapped to a CRM user before sending SMS. Please contact your admin to set up your CRM mapping.' });
        }
      }

      // Derive portalId from assignment if not provided (use the number's org)
      if (!portalId && assignment.brand) {
        const portals = await storage.getPortals(assignmentOrgId);
        const portal = portals.find((p: any) => p.name === assignment.brand);
        if (portal) {
          portalId = portal.id;
        }
      }

      // Verify portal matches if provided
      if (portalId && assignment.brand) {
        const portal = await storage.getPortal(portalId, assignmentOrgId);
        console.log('[CALL DEBUG] Portal check:', {
          portalId,
          portalName: portal?.name,
          assignmentBrand: assignment.brand,
          match: portal?.name === assignment.brand
        });
        if (portal && portal.name !== assignment.brand) {
          return res.status(403).json({ error: 'Unauthorized: number does not belong to selected portal' });
        }
      }

      const smsParams: any = {
        to,
        from,
        body: message,
      };
      
      // Rewrite media URLs to use production BASE_URL so Twilio can fetch them
      const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
      if (mediaUrl && Array.isArray(mediaUrl) && mediaUrl.length > 0) {
        smsParams.mediaUrl = mediaUrl.map((url: string) => {
          if (url.includes('/objects/')) {
            const objectPath = url.substring(url.indexOf('/objects/'));
            return `${baseUrl}${objectPath}`;
          }
          return url;
        });
        console.log('[SMS Send] Media URLs rewritten:', smsParams.mediaUrl);
      }
      
      const result = await twilioService.sendSms(smsParams);

      await storage.createSmsEvent({
        messageSid: result.messageSid,
        direction: 'outbound',
        fromNumber: from,
        toNumber: to,
        messageBody: message,
        portalId: portalId || null,
        userId: userId || null,
        organizationId: assignmentOrgId,
        status: result.status,
      });

      // Create conversation and message for SMS Messages UI
      // Use 'from' as ourNumber to ensure conversation is tied to the sending number
      const conversation = await storage.getOrCreateConversation(
        to, // contact's phoneNumber
        assignmentOrgId,
        from, // ourNumber - the number we're sending from
        portalId || undefined
      );

      // Enrich conversation with HubSpot contact info if available
      if (portalId && (!conversation.contactName || !conversation.hubspotContactId)) {
        const portal = await storage.getPortal(portalId, assignmentOrgId);
        if (portal?.accessToken) {
          try {
            const contact = await hubspotService.searchContactByPhone(portal, to);
            if (contact) {
              const firstName = contact.properties.firstname || '';
              const lastName = contact.properties.lastname || '';
              const contactName = `${firstName} ${lastName}`.trim() || contact.properties.email || 'Unknown Contact';
              
              await storage.updateConversation(conversation.id, assignmentOrgId, {
                contactName,
                hubspotContactId: contact.id,
              });
              
              // Update local conversation object
              conversation.contactName = contactName;
              conversation.hubspotContactId = contact.id;
            }
          } catch (error) {
            console.error('Error enriching conversation with contact data:', error);
          }
        }
      }

      // Map Twilio status to message status enum
      const statusMap: Record<string, any> = {
        'queued': 'queued',
        'sending': 'sending',
        'sent': 'sent',
        'delivered': 'delivered',
        'undelivered': 'undelivered',
        'failed': 'failed',
      };

      // Use schema parsing for consistency with conversations endpoint
      const messageData = insertMessageSchema.parse({
        conversationId: conversation.id,
        direction: 'outbound',
        body: message,
        fromNumber: from,
        toNumber: to,
        userId: userId || null,
        portalId: portalId || null,
        numMedia: mediaUrl && Array.isArray(mediaUrl) && mediaUrl.length > 0 ? mediaUrl.length : 0,
      });

      const newMessage = await storage.createMessage({
        ...messageData,
        organizationId: assignmentOrgId,
        messageSid: result.messageSid,
        status: statusMap[result.status] || 'queued',
      });

      // Create media records for MMS
      if (mediaUrl && Array.isArray(mediaUrl) && mediaUrl.length > 0) {
        for (const url of mediaUrl) {
          await storage.createMessageMedia({
            messageId: newMessage.id,
            contentType: 'image/jpeg', // Default, actual type unknown from URL
            url: url,
            size: null,
            filename: null,
          });
        }
      }

      const portal = portalId ? await storage.getPortal(portalId, assignmentOrgId) : null;
      if (portal) {
        const billingConfig = await storage.getBillingConfig();
        const smsRate = parseFloat(billingConfig.smsRate);

        await storage.createUsageLog({
          organizationId: assignmentOrgId,
          portalId: portal.id,
          eventType: 'SMS_OUT',
          twilioSid: result.messageSid,
          durationSeconds: 0,
          segments: 1,
          twilioCost: smsRate.toString(),
          billableUsageCost: smsRate.toString(),
        });

        // HubSpot logging - log to ALL portals where the contact exists
        // This ensures contacts in both Acme and Globex get logged in both CRMs
        const loggedPortals: string[] = [];
        
        // First try the selected portal
        if (portal.accessToken) {
          try {
            const contact = await hubspotService.searchContactByPhone(portal, to);
            if (contact) {
              await hubspotService.createSmsNote(portal, contact.id, {
                body: message,
                fromNumber: from,
                toNumber: to,
                direction: 'OUTBOUND',
              });
              loggedPortals.push(portal.name);
              console.log(`[SMS Send] Logged to HubSpot portal: ${portal.name} (selected portal)`);
            }
          } catch (error: any) {
            console.error('Error creating HubSpot SMS note:', error);
            await storage.createFailedEvent({
              organizationId: portal.organizationId,
              eventType: 'SMS_NOTE',
              portalId: portal.id,
              payload: JSON.stringify({ to, from, message }),
              errorMessage: error.message,
              nextRetryAt: new Date(Date.now() + 2 * 60 * 1000),
            });
          }
        }
        
        // ALWAYS search other portals too - contact may exist in multiple CRMs
        // Get all number assignments for this phone number across ALL orgs
        const allAssignments = await storage.getNumberAssignmentsByPhone(from);
        
        // Collect all unique org IDs where this number is assigned (filter nulls)
        const orgIds = Array.from(new Set(allAssignments.map(a => a.organizationId).filter((id): id is string => id !== null)));
        
        // Search portals in all those orgs
        for (const orgId of orgIds) {
          const orgPortals = await storage.getPortals(orgId);
          for (const otherPortal of orgPortals) {
            if (otherPortal.id === portal.id) continue; // Skip already-checked portal
            if (!otherPortal.accessToken) continue;
            
            try {
              const contact = await hubspotService.searchContactByPhone(otherPortal, to);
              if (contact) {
                await hubspotService.createSmsNote(otherPortal, contact.id, {
                  body: message,
                  fromNumber: from,
                  toNumber: to,
                  direction: 'OUTBOUND',
                });
                loggedPortals.push(otherPortal.name);
                console.log(`[SMS Send] Logged to HubSpot portal: ${otherPortal.name} (cross-org lookup)`);
              }
            } catch (error: any) {
              console.error(`Error searching portal ${otherPortal.name}:`, error.message);
            }
          }
        }
        
        if (loggedPortals.length === 0) {
          console.log(`[SMS Send] Contact not found in any connected HubSpot portal for number: ${to}`);
        } else {
          console.log(`[SMS Send] Logged to ${loggedPortals.length} portal(s): ${loggedPortals.join(', ')}`);
        }
      }

      res.status(200).json({ 
        success: true, 
        messageSid: result.messageSid,
        status: result.status
      });
    } catch (error) {
      console.error('Error sending SMS:', error);
      res.status(500).json({ error: 'Failed to send SMS' });
    }
  });

  // Bulk SMS with merge field support
  app.post("/api/bulk-sms/send", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { portalId, listId, fromNumber, message, phoneField, mediaUrl } = req.body;

      if (!portalId || !listId || !fromNumber || !message) {
        return res.status(400).json({ error: 'Missing required fields' });
      }

      // Validate phoneField option (defaults to 'any' for backwards compatibility)
      const validPhoneFields = ['any', 'phone', 'mobilephone'];
      const selectedPhoneField = validPhoneFields.includes(phoneField) ? phoneField : 'any';

      // Get portal (cross-org for platform admins)
      const portal = await findPortalCrossOrg(req, portalId);
      if (!portal) {
        return res.status(404).json({ error: 'Portal not found' });
      }

      // Validate from number - check across all orgs for platform admins
      let assignment: any = null;
      const numbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
      assignment = numbers.find((n: any) => n.phoneNumber === fromNumber);
      if (!assignment && req.orgContext!.role === 'platform_admin') {
        const authUserId = getUserId(req);
        const memberships = await storage.getUserMemberships(authUserId);
        for (const m of memberships) {
          if (m.organizationId && m.organizationId !== req.orgContext!.organizationId) {
            const orgNumbers = await storage.getNumberAssignments(m.organizationId);
            assignment = orgNumbers.find((n: any) => n.phoneNumber === fromNumber);
            if (assignment) break;
          }
        }
      }
      if (!assignment) {
        return res.status(403).json({ error: 'Unauthorized: from number not found' });
      }

      const bulkUsage = await checkUsageAllowed(portal.organizationId || req.orgContext!.organizationId, 'sms_out');
      if (!bulkUsage.allowed) {
        return res.status(402).json({ error: bulkUsage.reason });
      }

      // Extract merge field names from message template
      const mergeFieldMatches = message.match(/\{\{(\w+)\}\}/g);
      const mergeFieldNames = mergeFieldMatches 
        ? [...new Set(mergeFieldMatches.map((m: string) => m.replace(/[{}]/g, '')))]
        : [];

      // Get contacts with required properties (include name fields for conversation display)
      const requiredProperties = [...new Set([
        'phone', 
        'mobilephone',
        'firstname',
        'lastname',
        'email',
        'hs_searchable_calculated_name',
        ...mergeFieldNames
      ])];

      // Use the portal's organization for data storage (important for cross-org sends)
      const bulkOrgId = portal.organizationId || req.orgContext!.organizationId;

      const contacts = await hubspotService.getListContactsWithProperties(
        portal, 
        listId, 
        requiredProperties,
        1000 // Max 1000 contacts per bulk send
      );

      let sent = 0;
      let failed = 0;
      const errors: string[] = [];
      const isMms = mediaUrl && typeof mediaUrl === 'string' && mediaUrl.startsWith('http');
      const delayMs = isMms ? 1000 : 200;

      const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

      // Send SMS to each contact with throttling to avoid Twilio rate limits
      for (let ci = 0; ci < contacts.length; ci++) {
        const contact = contacts[ci];
        if (ci > 0) await sleep(delayMs);
        try {
          // Get phone number based on user preference
          let phoneNumber: string | undefined;
          if (selectedPhoneField === 'phone') {
            phoneNumber = contact.properties.phone;
          } else if (selectedPhoneField === 'mobilephone') {
            phoneNumber = contact.properties.mobilephone;
          } else {
            // 'any' - phone first, then mobile fallback
            phoneNumber = contact.properties.phone || contact.properties.mobilephone;
          }
          
          if (!phoneNumber) {
            failed++;
            const fieldLabel = selectedPhoneField === 'phone' ? 'phone' : 
                              selectedPhoneField === 'mobilephone' ? 'mobile phone' : 'phone number';
            errors.push(`Contact ${contact.id}: No ${fieldLabel}`);
            continue;
          }

          // Replace merge fields with actual values
          let personalizedMessage = message;
          for (const fieldName of mergeFieldNames) {
            const fieldValue = contact.properties[fieldName] || '';
            personalizedMessage = personalizedMessage.replace(
              new RegExp(`\\{\\{${fieldName}\\}\\}`, 'g'),
              fieldValue
            );
          }

          // Send SMS via Twilio with retry on rate limit
          const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
          const smsParams: any = {
            to: phoneNumber,
            from: fromNumber,
            body: personalizedMessage,
          };
          if (isMms) {
            let rewrittenUrl = mediaUrl;
            if (mediaUrl.includes('/objects/')) {
              const objectPath = mediaUrl.substring(mediaUrl.indexOf('/objects/'));
              rewrittenUrl = `${baseUrl}${objectPath}`;
            }
            smsParams.mediaUrl = [rewrittenUrl];
          }
          let result;
          for (let attempt = 0; attempt < 3; attempt++) {
            try {
              result = await twilioService.sendSms(smsParams);
              break;
            } catch (twilioErr: any) {
              const is429 = twilioErr?.status === 429 || twilioErr?.message?.includes('429') || twilioErr?.message?.includes('Too Many Requests');
              if (is429 && attempt < 2) {
                console.log(`[Bulk SMS] Rate limited on contact ${contact.id}, retry ${attempt + 1} after ${(attempt + 1) * 2}s`);
                await sleep((attempt + 1) * 2000);
                continue;
              }
              throw twilioErr;
            }
          }
          if (!result) throw new Error('Failed to send after retries');

          // Log event
          await storage.createSmsEvent({
            messageSid: result.messageSid,
            direction: 'outbound',
            fromNumber: fromNumber,
            toNumber: phoneNumber,
            messageBody: personalizedMessage,
            portalId: portalId,
            userId: null,
            organizationId: bulkOrgId,
            status: result.status,
          });

          // Create conversation and message for UI
          const conversation = await storage.getOrCreateConversation(
            phoneNumber,
            bulkOrgId,
            fromNumber,
            portalId
          );

          const firstName = contact.properties.firstname || '';
          const lastName = contact.properties.lastname || '';
          const calculatedName = contact.properties.hs_searchable_calculated_name;
          const contactName = `${firstName} ${lastName}`.trim() || calculatedName || contact.properties.email || 'Unknown Contact';
          await storage.updateConversation(conversation.id, bulkOrgId, {
            contactName,
            hubspotContactId: contact.id,
          });

          const createdMsg = await storage.createMessage({
            conversationId: conversation.id,
            direction: 'outbound',
            body: personalizedMessage,
            fromNumber: fromNumber,
            toNumber: phoneNumber,
            userId: null,
            portalId: portalId,
            numMedia: mediaUrl ? 1 : 0,
            organizationId: bulkOrgId,
            messageSid: result.messageSid,
            status: 'queued',
          });

          if (mediaUrl && createdMsg) {
            try {
              let storedUrl = mediaUrl;
              if (mediaUrl.includes('/objects/')) {
                storedUrl = `${baseUrl}${mediaUrl.substring(mediaUrl.indexOf('/objects/'))}`;
              }
              await storage.createMessageMedia({
                messageId: createdMsg.id,
                contentType: 'image/jpeg',
                url: storedUrl,
                organizationId: bulkOrgId,
              });
            } catch (mediaErr) {
              console.error('Error storing bulk SMS media record:', mediaErr);
            }
          }

          // Log usage
          const billingConfig = await storage.getBillingConfig();
          const smsRate = parseFloat(billingConfig.smsRate);
          await storage.createUsageLog({
            organizationId: bulkOrgId,
            portalId: portalId,
            eventType: 'SMS_OUT',
            twilioSid: result.messageSid,
            durationSeconds: 0,
            segments: 1,
            twilioCost: smsRate.toString(),
            billableUsageCost: smsRate.toString(),
          });

          // Create HubSpot note
          if (portal.accessToken) {
            try {
              await hubspotService.createSmsNote(portal, contact.id, {
                body: personalizedMessage,
                fromNumber: fromNumber,
                toNumber: phoneNumber,
                direction: 'OUTBOUND',
              });
            } catch (error: any) {
              console.error(`Error creating HubSpot note for contact ${contact.id}:`, error);
            }
          }

          sent++;
          if (sent % 25 === 0) {
            console.log(`[Bulk SMS] Progress: ${sent + failed}/${contacts.length} (${sent} sent, ${failed} failed)`);
          }
        } catch (error: any) {
          failed++;
          errors.push(`Contact ${contact.id}: ${error.message}`);
          console.error(`Error sending SMS to contact ${contact.id}:`, error);
        }
      }

      console.log(`[Bulk SMS] Complete: ${sent} sent, ${failed} failed out of ${contacts.length} contacts`);

      res.status(200).json({
        success: true,
        sent,
        failed,
        total: contacts.length,
        errors: errors.slice(0, 10), // Return first 10 errors only
      });
    } catch (error) {
      console.error('Error sending bulk SMS:', error);
      res.status(500).json({ error: 'Failed to send bulk SMS' });
    }
  });

  app.post("/api/calls/make", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      let { to, from, portalId, userId, record } = req.body;

      if (!to || !from) {
        return res.status(400).json({ error: 'Missing required fields: to, from' });
      }

      // Normalize portalId (treat "none" as null)
      if (portalId === 'none' || portalId === '') {
        portalId = null;
      }

      // Authorization: validate `from` number exists and belongs to the portal
      const numbers = await storage.getNumberAssignments(req.orgContext!.organizationId);
      const assignment = numbers.find((n: any) => n.phoneNumber === from);
      
      if (!assignment) {
        return res.status(403).json({ error: 'Unauthorized: from number not found in system' });
      }

      const callUsage = await checkUsageAllowed(req.orgContext!.organizationId, 'voice_out');
      if (!callUsage.allowed) {
        return res.status(402).json({ error: callUsage.reason });
      }

      // Role-based number access: salespeople can only use their assigned numbers
      const isAdmin = req.orgContext!.role === 'admin' || req.orgContext!.role === 'platform_admin';
      if (!isAdmin) {
        // Salesperson: must be assigned to this number (via membershipId)
        // Normalize IDs to strings to avoid type mismatch issues
        const userMembershipId = String(req.orgContext!.membershipId);
        const assignmentMembershipId = assignment.membershipId ? String(assignment.membershipId) : null;
        if (assignmentMembershipId !== userMembershipId) {
          return res.status(403).json({ error: 'You are not authorized to use this number' });
        }

        // Salesperson: must have a CRM mapping to make calls
        const authUserId = getUserId(req);
        const hasCrmMapping = await storage.hasAnyCrmMapping(authUserId, req.orgContext!.membershipId, req.orgContext!.organizationId);
        if (!hasCrmMapping) {
          return res.status(403).json({ error: 'You must be mapped to a CRM user before making calls. Please contact your admin to set up your CRM mapping.' });
        }
      }

      // Derive portalId from assignment if not provided
      if (!portalId && assignment.brand) {
        const portals = await storage.getPortals(req.orgContext!.organizationId);
        const portal = portals.find((p: any) => p.name === assignment.brand);
        if (portal) {
          portalId = portal.id;
        }
      }

      // Verify portal matches if provided
      if (portalId && assignment.brand) {
        const portal = await storage.getPortal(portalId, req.orgContext!.organizationId);
        console.log('[CALL DEBUG] Portal check:', {
          portalId,
          portalName: portal?.name,
          assignmentBrand: assignment.brand,
          match: portal?.name === assignment.brand
        });
        if (portal && portal.name !== assignment.brand) {
          return res.status(403).json({ error: 'Unauthorized: number does not belong to selected portal' });
        }
      }

      // Pre-generate token BEFORE making the call (we don't have callSid yet)
      // Use a temporary ID to generate token, then update with real callSid
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).substr(2, 9)}`;
      
      // CRITICAL: Use production URL for Twilio webhooks - localhost can't receive callbacks
      const productionBaseUrl = process.env.BASE_URL || 'http://localhost:5000';
      
      // Make the call with token in URL
      const result = await twilioService.makeCall({
        to,
        from,
        url: `${productionBaseUrl}/voice/outbound-twiml?tempId=${tempId}`,
        statusCallback: `${productionBaseUrl}/voice/status`,
        record: record || false,
      });

      // Generate real token with actual callSid
      const token = generateOutboundToken(result.callSid, to, from, portalId || null);

      // Store call state with token for secure TwiML generation
      // Store by both tempId (for initial request) and callSid (for validation)
      outboundCallState.set(tempId, { 
        to, 
        from, 
        portalId: portalId || null,
        organizationId: req.orgContext!.organizationId,
        token,
        timestamp: Date.now(),
        callSid: result.callSid
      });
      
      outboundCallState.set(result.callSid, { 
        to, 
        from, 
        portalId: portalId || null,
        organizationId: req.orgContext!.organizationId,
        token,
        timestamp: Date.now(),
        callSid: result.callSid
      });
      
      // Clean up after 5 minutes
      setTimeout(() => {
        outboundCallState.delete(tempId);
        outboundCallState.delete(result.callSid);
      }, 5 * 60 * 1000);

      // Map Twilio status to our enum values
      const statusMap: Record<string, any> = {
        'queued': 'ringing',
        'ringing': 'ringing',
        'in-progress': 'in-progress',
        'completed': 'completed',
        'busy': 'busy',
        'no-answer': 'no_answer',
        'canceled': 'missed',
        'failed': 'missed',
      };
      
      const mappedStatus = statusMap[result.status] || 'ringing';

      await storage.createCallEvent({
        callSid: result.callSid,
        direction: 'outbound',
        fromNumber: from,
        toNumber: to,
        portalId: portalId || null,
        userId: userId || null,
        status: mappedStatus,
        duration: 0,
        organizationId: req.orgContext!.organizationId,
      });

      res.status(200).json({ 
        success: true, 
        callSid: result.callSid,
        status: result.status
      });
    } catch (error) {
      console.error('Error making call:', error);
      res.status(500).json({ error: 'Failed to make call' });
    }
  });

  app.post("/api/calls/:callSid/hangup", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      await twilioService.updateCall(req.params.callSid, { status: 'completed' }, { orgId: req.orgContext?.organizationId });
      res.status(200).json({ success: true });
    } catch (error) {
      console.error('Error hanging up call:', error);
      res.status(500).json({ error: 'Failed to hang up call' });
    }
  });

  app.get("/api/calls/:callSid/status", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const status = await twilioService.getCallStatus(req.params.callSid, { orgId: req.orgContext?.organizationId });
      res.status(200).json(status);
    } catch (error) {
      console.error('Error fetching call status:', error);
      res.status(500).json({ error: 'Failed to fetch call status' });
    }
  });

  // Softphone diagnostics: browsers report device/call events (see voiceLog in
  // SoftphoneProvider) so inbound-call failures can be traced to a tab/window.
  app.post("/api/voice/client-log", requireRole("platform_admin", "admin", "salesperson"), (req, res) => {
    const { pageId, path, event, detail } = req.body || {};
    console.log(
      `[VoiceClient] member=${req.orgContext!.membershipId} page=${String(pageId).slice(0, 12)} ` +
      `path=${String(path).slice(0, 60)} ${String(event).slice(0, 40)} ${JSON.stringify(detail ?? {}).slice(0, 400)}`,
    );
    res.sendStatus(204);
  });

  app.post("/api/voice/token", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { phoneNumber, portalId } = req.body;
      
      console.log(`[Voice Token] Request from ${req.orgContext!.membershipId} (${req.orgContext!.role}) for phone: ${phoneNumber}`);

      if (!phoneNumber) {
        return res.status(400).json({ error: 'Phone number is required' });
      }

      // Get number assignment within the user's organization context
      const numberAssignments = await storage.getNumberAssignmentsByPhone(phoneNumber, req.orgContext!.organizationId);
      const numberAssignment = numberAssignments[0];
      if (!numberAssignment) {
        console.log(`[Voice Token] Number ${phoneNumber} not found in org ${req.orgContext!.organizationId}`);
        return res.status(403).json({ error: 'Number not assigned in your organization' });
      }

      // Role-based number access: salespeople can only use their assigned numbers
      const isAdmin = req.orgContext!.role === 'admin' || req.orgContext!.role === 'platform_admin';
      if (!isAdmin) {
        // Salesperson: must be assigned to this number (via membershipId)
        // Normalize IDs to strings to avoid type mismatch issues
        const userMembershipId = String(req.orgContext!.membershipId);
        const assignmentMembershipId = numberAssignment.membershipId ? String(numberAssignment.membershipId) : null;
        console.log(`[Voice Token] Salesperson check: user=${userMembershipId} vs assignment=${assignmentMembershipId}`);
        if (assignmentMembershipId !== userMembershipId) {
          console.log(`[Voice Token] DENIED: Membership mismatch`);
          return res.status(403).json({ error: 'You are not authorized to use this number' });
        }

        // Salesperson: must have a CRM mapping to use voice features
        const authUserId = getUserId(req);
        const hasCrmMapping = await storage.hasAnyCrmMapping(authUserId, req.orgContext!.membershipId, req.orgContext!.organizationId);
        if (!hasCrmMapping) {
          console.log(`[Voice Token] DENIED: No CRM mapping for user ${authUserId}`);
          return res.status(403).json({ error: 'You must be mapped to a CRM user before making calls. Please contact your admin to set up your CRM mapping.' });
        }
      }

      // Use membership ID for identity to ensure inbound calls reach the right user
      // regardless of which phone number they selected in the softphone
      const membershipId = req.orgContext!.membershipId;
      const identity = `user_${membershipId}`;
      const token = twilioService.generateVoiceToken(identity, phoneNumber, portalId, req.orgContext!.organizationId);

      // Store identity context for fallback when Twilio sends anonymous/suppressed caller IDs
      voiceIdentityContext.set(identity, {
        organizationId: req.orgContext!.organizationId,
        membershipId: membershipId,
        phoneNumber: phoneNumber,
        portalId: portalId || null,
        timestamp: Date.now()
      });
      
      // Also store with client: prefix for direct webhook lookups
      voiceIdentityContext.set(`client:${identity}`, {
        organizationId: req.orgContext!.organizationId,
        membershipId: membershipId,
        phoneNumber: phoneNumber,
        portalId: portalId || null,
        timestamp: Date.now()
      });

      res.json({ 
        token,
        identity,
        phoneNumber,
        portalId: portalId || null
      });
    } catch (error) {
      console.error('Error generating voice token:', error);
      res.status(500).json({ error: 'Failed to generate voice token' });
    }
  });

  // Generate voice tokens for ALL of user's memberships (for multi-org inbound call support)
  app.post("/api/voice/tokens-all", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const authUserId = getUserId(req);
      
      // Get all memberships for this user
      const allMemberships = await storage.getUserMemberships(authUserId);
      console.log(`[Voice Tokens All] User ${authUserId} has ${allMemberships.length} memberships`);
      
      const tokens: Array<{
        membershipId: string;
        organizationId: string;
        identity: string;
        token: string;
        phoneNumber: string | null;
      }> = [];
      
      const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      const processedOrgs = new Set<string>();
      let hasRealMembership = false;
      
      for (const membership of allMemberships) {
        // Skip virtual platform admin memberships (they have non-UUID IDs like "platform-admin-...")
        if (!uuidRegex.test(membership.id)) {
          console.log(`[Voice Tokens All] Skipping virtual membership: ${membership.id}`);
          continue;
        }
        
        hasRealMembership = true;
        processedOrgs.add(membership.organizationId);
        
        // Get phone number assignments for this membership
        const numberAssignments = await storage.getNumberAssignmentsByMembership(membership.id);
        
        if (numberAssignments.length > 0) {
          // User has assigned numbers in this org - generate a token
          const identity = `user_${membership.id}`;
          const phoneNumber = numberAssignments[0].phoneNumber;
          const token = twilioService.generateVoiceToken(identity, phoneNumber, undefined, membership.organizationId);
          
          console.log(`[Voice Tokens All] Generated token for ${identity} (${membership.organizationId})`);
          
          tokens.push({
            membershipId: membership.id,
            organizationId: membership.organizationId,
            identity,
            token,
            phoneNumber
          });
          
          // Store identity context
          voiceIdentityContext.set(identity, {
            organizationId: membership.organizationId,
            membershipId: membership.id,
            phoneNumber,
            portalId: null,
            timestamp: Date.now()
          });
          voiceIdentityContext.set(`client:${identity}`, {
            organizationId: membership.organizationId,
            membershipId: membership.id,
            phoneNumber,
            portalId: null,
            timestamp: Date.now()
          });
        }
      }
      
      // If user is platform admin with only virtual memberships, create tokens for each org
      if (!hasRealMembership && tokens.length === 0) {
        console.log(`[Voice Tokens All] Platform admin with no real memberships, checking virtual orgs...`);
        
        for (const membership of allMemberships) {
          if (uuidRegex.test(membership.id)) continue; // Skip real memberships (already processed)
          if (processedOrgs.has(membership.organizationId)) continue; // Already have token for this org
          
          // Get any available phone number from this organization
          const orgNumbers = await storage.getNumberAssignments(membership.organizationId);
          if (orgNumbers && orgNumbers.length > 0) {
            // Use a special identity for platform admin that includes their user ID
            const identity = `platform_admin_${authUserId}_${membership.organizationId.substring(0, 8)}`;
            const phoneNumber = orgNumbers[0].phoneNumber;
            const token = twilioService.generateVoiceToken(identity, phoneNumber, undefined, membership.organizationId);
            
            console.log(`[Voice Tokens All] Generated platform admin token for ${identity} using ${phoneNumber}`);
            
            tokens.push({
              membershipId: membership.id,
              organizationId: membership.organizationId,
              identity,
              token,
              phoneNumber
            });
            
            // Store identity context
            voiceIdentityContext.set(identity, {
              organizationId: membership.organizationId,
              membershipId: membership.id,
              phoneNumber,
              portalId: null,
              timestamp: Date.now()
            });
            voiceIdentityContext.set(`client:${identity}`, {
              organizationId: membership.organizationId,
              membershipId: membership.id,
              phoneNumber,
              portalId: null,
              timestamp: Date.now()
            });
            
            processedOrgs.add(membership.organizationId);
          }
        }
      }
      
      console.log(`[Voice Tokens All] Returning ${tokens.length} tokens for user ${authUserId}`);
      res.json({ tokens });
    } catch (error) {
      console.error('Error generating voice tokens:', error);
      res.status(500).json({ error: 'Failed to generate voice tokens' });
    }
  });

  const isValidCallerId = (num: string | undefined): boolean => {
    if (!num) return false;
    if (num.toLowerCase() === 'anonymous' || num.toLowerCase() === 'restricted') return false;
    if (num.includes('*') || num === '0000000000') return false;
    return /^\+1\d{10}$/.test(num);
  };

  const extractPhoneFromIdentity = (identity: string | undefined): string | null => {
    if (!identity) return null;
    const match = identity.match(/client:user_(\d{10,11})$/);
    if (match) {
      const digits = match[1];
      return digits.length === 11 && digits.startsWith('1') ? `+${digits}` : `+1${digits}`;
    }
    const digitsOnly = identity.replace(/\D/g, '');
    if (digitsOnly.length >= 10) {
      const last11 = digitsOnly.slice(-11);
      if (last11.length === 11 && last11.startsWith('1')) {
        return `+${last11}`;
      }
      const last10 = digitsOnly.slice(-10);
      if (last10.length === 10) {
        return `+1${last10}`;
      }
    }
    return null;
  };

  app.post("/api/voice/outbound", async (req, res) => {
    const { To, From } = req.body;
    
    console.log('Voice SDK outbound call:', { To, From });

    const VoiceResponse = twilio.twiml.VoiceResponse;
    const twiml = new VoiceResponse();

    if (!To) {
      twiml.say('Invalid phone number');
      twiml.hangup();
    } else {
      let callerId: string | undefined;
      let organizationId: number | undefined;
      
      // Method 1: Try to extract phone from Voice SDK identity
      const phoneFromIdentity = extractPhoneFromIdentity(From);
      if (phoneFromIdentity) {
        console.log('Extracted phone from identity:', phoneFromIdentity);
        const numberAssignment = await storage.getNumberAssignmentByPhone(phoneFromIdentity);
        if (numberAssignment) {
          callerId = numberAssignment.phoneNumber;
          organizationId = numberAssignment.organizationId;
          console.log('Using assigned phone as caller ID:', callerId);
        }
      }
      
      // Method 2: Check identity context (stored when token was generated)
      let membershipId: string | undefined;
      if (!callerId && From) {
        const identityCtx = voiceIdentityContext.get(From);
        if (identityCtx) {
          console.log('Found identity context:', identityCtx);
          callerId = identityCtx.phoneNumber;
          organizationId = identityCtx.organizationId;
          membershipId = identityCtx.membershipId;
          console.log('Using identity context caller ID:', callerId);
        }
      }
      
      // Method 3: Direct E.164 validation
      if (!callerId && isValidCallerId(From)) {
        callerId = From;
      }
      
      // Method 4: Fallback to USER'S assigned number only (not any org number)
      // This prevents calls from going out with someone else's caller ID
      if (!callerId && membershipId) {
        console.log('Looking for user fallback with membershipId:', membershipId);
        const userNumbers = await storage.getNumbersByMembershipId(membershipId);
        const validNumber = userNumbers.find((n: string) => isValidCallerId(n));
        if (validNumber) {
          callerId = validNumber;
          console.log('Using user-assigned fallback caller ID:', callerId);
        }
      }
      
      const outboundUsage = callerId && organizationId
        ? await checkUsageAllowed(String(organizationId), 'voice_out')
        : { allowed: true as boolean, reason: undefined as string | undefined };

      if (!callerId) {
        console.error('No valid caller ID available, rejecting call');
        twiml.say('Unable to complete the call. No valid caller ID available.');
        twiml.hangup();
      } else if (!outboundUsage.allowed) {
        console.warn(`[Outbound Call] Blocked for org ${organizationId}: ${outboundUsage.reason}`);
        twiml.say("Your team's usage balance is empty. An admin can add funds on the Nuage Call Plan and billing page.");
        twiml.hangup();
      } else if (organizationId) {
        // The Dial action reports the call length when it ends, for usage metering.
        const base = (process.env.BASE_URL || `${req.protocol}://${req.get('host')}`).replace(/\/$/, '');
        twiml.dial({
          callerId: callerId,
          action: `${base}/voice/outbound-dial-complete?org=${encodeURIComponent(String(organizationId))}`,
          method: 'POST',
        }, To);
      } else {
        twiml.dial({
          callerId: callerId
        }, To);
      }
    }

    res.type('text/xml');
    res.send(twiml.toString());
  });

  // Called by Twilio when an outbound Voice SDK call's Dial ends: logs usage.
  app.post("/voice/outbound-dial-complete", async (req, res) => {
    res.type('text/xml');
    res.send('<?xml version="1.0" encoding="UTF-8"?><Response/>');
    try {
      const orgId = String(req.query.org || '');
      const { DialCallSid, CallSid, DialCallDuration, DialCallStatus, RecordingUrl } = req.body || {};
      const duration = parseInt(DialCallDuration || '0', 10);

      // Update the call history row for this call, if it has one.
      const event = CallSid ? await storage.getCallEventByCallSid(CallSid) : undefined;
      if (event && event.organizationId === orgId) {
        const statusMap: Record<string, any> = {
          completed: 'completed', answered: 'completed', busy: 'busy',
          'no-answer': 'no_answer', canceled: 'missed', failed: 'missed',
        };
        await storage.updateCallEvent(event.id, event.organizationId, {
          status: statusMap[DialCallStatus] || 'completed',
          duration,
          durationSeconds: duration,
          recordingUrl: RecordingUrl || event.recordingUrl,
        });
      }

      if (!orgId || !/^[0-9a-f-]{36}$/i.test(orgId) || !(duration > 0)) return;
      const org = await storage.getOrganization(orgId);
      if (!org) return;
      const billingConfig = await storage.getBillingConfig();
      const cost = (duration / 60) * parseFloat(billingConfig.voiceRate);
      await storage.createUsageLog({
        organizationId: orgId,
        portalId: null,
        eventType: 'VOICE_OUT',
        twilioSid: DialCallSid || CallSid,
        durationSeconds: duration,
        segments: 0,
        twilioCost: cost.toString(),
        billableUsageCost: cost.toString(),
      });
    } catch (err) {
      console.error('[Outbound Call] Failed to log usage:', err);
    }
  });

  app.post("/voice/outbound-twiml", async (req, res) => {
    console.log('[Outbound TwiML] Webhook received:', { 
      body: req.body, 
      query: req.query,
      headers: { 'x-twilio-signature': req.headers['x-twilio-signature'] ? 'present' : 'missing' }
    });
    
    const { CallSid } = req.body;
    const { tempId } = req.query;
    
    // Validate Twilio webhook signature
    const twilioSignature = req.headers['x-twilio-signature'] as string;
    const url = `${process.env.BASE_URL || `http://localhost:${process.env.PORT || 5000}`}${req.url}`;
    
    // Note: Twilio signature validation requires the auth token
    // For now, we'll rely on tempId validation. In production, uncomment below:
    /*
    const twilio = require('twilio');
    if (!twilio.validateRequest(
      process.env.TWILIO_AUTH_TOKEN!,
      twilioSignature,
      url,
      req.body
    )) {
      console.error('Invalid Twilio signature');
      res.status(403).send('Forbidden');
      return;
    }
    */
    
    // Lookup by tempId first (for initial request), then by CallSid
    let callState = tempId ? outboundCallState.get(tempId as string) : null;
    if (!callState) {
      callState = outboundCallState.get(CallSid);
    }
    
    if (!callState) {
      // No state found — this is a direct Twilio Device SDK call (device.connect())
      // The To and From come directly in the body as device.connect() params
      const To = req.body.To;
      const From = req.body.From;
      const AccountSid = req.body.AccountSid;

      // Verify this came from our Twilio account
      const validAccountSid = AccountSid === process.env.TWILIO_ACCOUNT_SID ||
                              AccountSid === process.env.AIPP_TWILIO_ACCOUNT_SID ||
                              Boolean(getOrgIdForAccountSid(AccountSid));

      if (!validAccountSid || !To || !From) {
        console.error('Unauthorized outbound call attempt - not found:', { CallSid, tempId, To, From, AccountSid });
        res.type('text/xml');
        res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>This call could not be completed.</Say>
  <Hangup/>
</Response>`);
        return;
      }

      console.log('[Outbound TwiML] Direct Device SDK call:', { To, From, CallSid });
      const baseUrl = process.env.BASE_URL || 'http://localhost:5000';

      // Work out whose call this is, for plan limits, usage and call history:
      // the Voice SDK identity (user_<membershipId>) first, then the caller ID's owner.
      let sdkOrgId: string | undefined;
      try {
        const identity = String(req.body.Caller || '').replace(/^client:/, '');
        const ctx = voiceIdentityContext.get(identity) || voiceIdentityContext.get(`client:${identity}`);
        if (ctx?.organizationId) sdkOrgId = String(ctx.organizationId);
        const memberMatch = !sdkOrgId && identity.match(/^user_([0-9a-f-]{36})$/i);
        if (memberMatch) sdkOrgId = (await storage.getMembershipById(memberMatch[1]))?.organizationId || undefined;
        if (!sdkOrgId) {
          const assignment = await storage.getNumberAssignmentByPhone(From);
          if (assignment?.organizationId) sdkOrgId = String(assignment.organizationId);
        }
      } catch (err) {
        console.error('[Outbound TwiML] Could not resolve the caller organization:', err);
      }

      if (sdkOrgId) {
        const usage = await checkUsageAllowed(sdkOrgId, 'voice_out');
        if (!usage.allowed) {
          console.warn(`[Outbound TwiML] Blocked for org ${sdkOrgId}: ${usage.reason}`);
          res.type('text/xml');
          res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Your team's usage balance is empty. An admin can add funds on the Nuage Call Plan and billing page.</Say>
  <Hangup/>
</Response>`);
          return;
        }
        await storage.createCallEvent({
          callSid: CallSid,
          direction: 'outbound',
          fromNumber: From,
          toNumber: To,
          portalId: null,
          userId: null,
          status: 'ringing',
          duration: 0,
          organizationId: sdkOrgId,
        }).catch((err) => console.error('[Outbound TwiML] Could not record the call:', err?.message));
      }

      // The Dial action records the call's outcome and meters its minutes.
      const dialAction = sdkOrgId
        ? `${baseUrl}/voice/outbound-dial-complete?org=${encodeURIComponent(sdkOrgId)}`
        : `${baseUrl}/voice/status`;
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial callerId="${From}" timeout="30" record="record-from-answer" action="${dialAction}" method="POST">${To}</Dial>
</Response>`);
      return;
    }

    // Validate token (ensures no replay attacks and correct binding)
    const actualCallSid = callState.callSid || CallSid;
    const isValid = validateOutboundToken(
      callState.token,
      actualCallSid,
      callState.to,
      callState.from,
      callState.portalId
    );

    if (!isValid) {
      console.error('Invalid or expired token:', { CallSid, tempId });
      if (tempId) outboundCallState.delete(tempId as string);
      outboundCallState.delete(CallSid);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>This call could not be completed.</Say>
  <Hangup/>
</Response>`);
      return;
    }

    // Delete token after first use to prevent replay
    if (tempId) outboundCallState.delete(tempId as string);
    outboundCallState.delete(CallSid);
    if (callState.callSid && callState.callSid !== CallSid) {
      outboundCallState.delete(callState.callSid);
    }
    
    let callerId = callState.from;
    
    // Validate the caller ID - do NOT fall back to any org number
    // The from number was already validated in /api/calls/make, so if it's invalid
    // here, something is wrong and we should reject rather than use someone else's number
    if (!isValidCallerId(callerId)) {
      console.error('Invalid caller ID in outbound-twiml - this should not happen:', callerId);
    }
    
    if (!isValidCallerId(callerId)) {
      console.error('No valid caller ID available for outbound-twiml');
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>Unable to complete the call. Please try again with a valid caller ID.</Say>
  <Hangup/>
</Response>`);
      return;
    }
    
    // No announcement - connect immediately for professional call experience
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial callerId="${callerId}" timeout="30" record="record-from-answer">${callState.to}</Dial>
</Response>`;
    
    console.log('[Outbound TwiML] Sending TwiML:', twiml);
    res.type('text/xml');
    res.send(twiml);
  });

  // ===== BILLING & REPORTS =====
  
  app.get("/api/billing/export-csv", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { startDate, endDate, portalId } = req.query;
      
      const start = startDate ? new Date(startDate as string) : new Date(new Date().getFullYear(), new Date().getMonth(), 1);
      const end = endDate ? new Date(endDate as string) : new Date();
      
      const logs = await storage.getUsageLogs(req.orgContext!.organizationId, portalId as string | undefined, start);
      const billingConfig = await storage.getBillingConfig();
      
      const filteredLogs = logs.filter(log => {
        const logDate = new Date(log.timestamp);
        return logDate >= start && logDate <= end;
      });
      
      let csv = 'Date,Event Type,Portal,Duration/Segments,Twilio Cost,Billable Cost\n';
      
      let totalTwilioCost = 0;
      let totalBillableCost = 0;
      
      for (const log of filteredLogs) {
        const portal = await storage.getPortal(log.portalId, req.orgContext!.organizationId);
        const date = new Date(log.timestamp).toISOString().split('T')[0];
        const durationOrSegments = log.durationSeconds ? `${log.durationSeconds}s` : `${log.segments || 0} segments`;
        
        csv += `${date},${log.eventType},${portal?.name || 'Unknown'},${durationOrSegments},${log.twilioCost},${log.billableUsageCost}\n`;
        
        totalTwilioCost += parseFloat(log.twilioCost);
        totalBillableCost += parseFloat(log.billableUsageCost);
      }
      
      csv += `\n`;
      csv += `Total Twilio Cost,,,,${totalTwilioCost.toFixed(4)}\n`;
      csv += `Total Billable Cost,,,,,${totalBillableCost.toFixed(4)}\n`;
      csv += `Monthly License Fee,,,,,${billingConfig.licenseFee}\n`;
      csv += `Grand Total,,,,,${(totalBillableCost + parseFloat(billingConfig.licenseFee)).toFixed(2)}\n`;
      
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="billing-report-${start.toISOString().split('T')[0]}-${end.toISOString().split('T')[0]}.csv"`);
      res.send(csv);
    } catch (error) {
      console.error('Error generating CSV export:', error);
      res.status(500).json({ error: 'Failed to generate CSV export' });
    }
  });

  // ===== IVR FLOWS =====

  // Get all IVR flows (optionally filtered by portal)
  app.get("/api/ivr/flows", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { portalId } = req.query;
      const flows = await storage.getIvrFlows(req.orgContext!.organizationId, portalId as string | undefined);
      res.json(flows);
    } catch (error) {
      console.error('Error fetching IVR flows:', error);
      res.status(500).json({ error: 'Failed to fetch IVR flows' });
    }
  });

  // Get a single IVR flow with nodes and edges
  app.get("/api/ivr/flows/:id", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { id } = req.params;
      const flow = await storage.getIvrFlow(id, req.orgContext!.organizationId);
      
      if (!flow) {
        res.status(404).json({ error: 'Flow not found' });
        return;
      }

      const nodes = await storage.getIvrNodes(id, req.orgContext!.organizationId);
      const edges = await storage.getIvrEdges(id, req.orgContext!.organizationId);

      res.json({ ...flow, nodes, edges });
    } catch (error) {
      console.error('Error fetching IVR flow:', error);
      res.status(500).json({ error: 'Failed to fetch IVR flow' });
    }
  });

  // Create a new IVR flow
  app.post("/api/ivr/flows", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertIvrFlowSchema.parse(req.body);
      const flow = await storage.createIvrFlow({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.json(flow);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error creating IVR flow:', error);
      res.status(500).json({ error: 'Failed to create IVR flow' });
    }
  });

  // Update an IVR flow
  app.patch("/api/ivr/flows/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      const data = insertIvrFlowSchema.partial().parse(req.body);
      const flow = await storage.updateIvrFlow(id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      
      if (!flow) {
        res.status(404).json({ error: 'Flow not found' });
        return;
      }

      res.json(flow);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error updating IVR flow:', error);
      res.status(500).json({ error: 'Failed to update IVR flow' });
    }
  });

  // Delete an IVR flow
  app.delete("/api/ivr/flows/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteIvrFlow(id, req.orgContext!.organizationId);
      res.json({ success: true });
    } catch (error) {
      console.error('Error deleting IVR flow:', error);
      res.status(500).json({ error: 'Failed to delete IVR flow' });
    }
  });

  // Validate an IVR flow
  app.get("/api/ivr/flows/:id/validate", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
    try {
      const { id } = req.params;
      const result = await ivrValidator.validateFlow(id);
      res.json(result);
    } catch (error) {
      console.error('Error validating IVR flow:', error);
      res.status(500).json({ error: 'Failed to validate IVR flow' });
    }
  });

  // Publish an IVR flow
  app.patch("/api/ivr/flows/:id/publish", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      
      const validation = await ivrValidator.validateFlow(id);
      if (!validation.valid) {
        res.status(400).json({ 
          error: 'Flow validation failed', 
          validationErrors: validation.errors,
          validationWarnings: validation.warnings,
        });
        return;
      }

      const flow = await storage.publishIvrFlow(id, req.orgContext!.organizationId);
      
      if (!flow) {
        res.status(404).json({ error: 'Flow not found' });
        return;
      }

      res.json(flow);
    } catch (error) {
      console.error('Error publishing IVR flow:', error);
      res.status(500).json({ error: 'Failed to publish IVR flow' });
    }
  });

  // Deploy an IVR flow to Twilio Studio
  app.post("/api/ivr/deploy", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { flowId, phoneNumber } = req.body;
      
      if (!flowId) {
        res.status(400).json({ error: 'flowId is required' });
        return;
      }

      const flow = await storage.getIvrFlow(flowId, req.orgContext!.organizationId);
      if (!flow) {
        res.status(404).json({ error: 'Flow not found' });
        return;
      }

      const validation = await ivrValidator.validateFlow(flowId);
      if (!validation.valid) {
        res.status(400).json({ 
          error: 'Flow validation failed. Cannot deploy invalid flow.', 
          validationErrors: validation.errors,
          validationWarnings: validation.warnings,
        });
        return;
      }

      const nodes = await storage.getIvrNodes(flowId, req.orgContext!.organizationId);
      const edges = await storage.getIvrEdges(flowId, req.orgContext!.organizationId);

      // Build phone-to-SIP client mapping for forward nodes
      // This converts phone numbers to SIP client identities so calls stay within Studio flow
      const phoneToSipClientMap = new Map<string, string>();
      const forwardNodes = nodes.filter(n => n.nodeType === 'forward');
      for (const node of forwardNodes) {
        const config = node.config as { phoneNumber?: string } | null;
        const phoneNum = config?.phoneNumber;
        if (phoneNum && !phoneNum.startsWith('client:')) {
          // Look up if this phone number is assigned to a user
          const assignment = await storage.getNumberAssignmentByPhone(phoneNum);
          if (assignment?.membershipId) {
            const sipClient = `client:user_${assignment.membershipId}`;
            phoneToSipClientMap.set(phoneNum, sipClient);
            console.log(`[IVR Deploy] Mapped ${phoneNum} -> ${sipClient}`);
          }
        }
      }

      // Use production BASE_URL for callbacks (not request host which could be dev)
      const baseUrl = process.env.BASE_URL || 
                      (process.env.REPLIT_DOMAINS ? `https://${process.env.REPLIT_DOMAINS.split(',')[0]}` : 
                      `${req.protocol}://${req.get('host')}`);
      console.log('📞 Deploying Studio Flow with base URL:', baseUrl);
      const studioFlowDefinition = convertIvrFlowToStudioFlow(flow, nodes, edges, baseUrl, phoneToSipClientMap);

      let studioFlowSid: string;
      
      if (flow.studioFlowSid) {
        try {
          await twilioService.updateStudioFlow(flow.studioFlowSid, flow.name, studioFlowDefinition);
          studioFlowSid = flow.studioFlowSid;
        } catch (updateError: any) {
          // If the Studio Flow was deleted from Twilio, create a new one
          const isNotFound = updateError.status === 404 || 
                            updateError.code === 20404 || 
                            (updateError.message && updateError.message.includes('was not found'));
          if (isNotFound) {
            console.log(`Studio Flow ${flow.studioFlowSid} not found in Twilio, creating a new one...`);
            studioFlowSid = await twilioService.createStudioFlow(flow.name, studioFlowDefinition);
            await storage.updateIvrFlowStudioSid(flowId, req.orgContext!.organizationId, studioFlowSid);
          } else {
            throw updateError;
          }
        }
      } else {
        studioFlowSid = await twilioService.createStudioFlow(flow.name, studioFlowDefinition);
        await storage.updateIvrFlowStudioSid(flowId, req.orgContext!.organizationId, studioFlowSid);
      }

      if (phoneNumber) {
        const phoneNumberSid = await twilioService.getPhoneNumberSidByNumber(phoneNumber);
        if (phoneNumberSid) {
          await twilioService.assignStudioFlowToNumber(phoneNumberSid, studioFlowSid);
        } else {
          console.warn(`Phone number ${phoneNumber} not found in Twilio account`);
        }
      }

      const updatedFlow = await storage.getIvrFlow(flowId, req.orgContext!.organizationId);
      
      res.json({
        success: true,
        studioFlowSid,
        flow: updatedFlow,
        phoneNumberAssigned: !!phoneNumber
      });
    } catch (error) {
      console.error('Error deploying IVR flow to Studio:', error);
      res.status(500).json({ error: 'Failed to deploy IVR flow to Twilio Studio' });
    }
  });

  // Force assign a Studio Flow to a phone number (admin utility)
  app.post("/api/ivr/force-assign", requireRole("platform_admin"), async (req, res) => {
    try {
      const { flowId, phoneNumber } = req.body;
      
      if (!flowId || !phoneNumber) {
        res.status(400).json({ error: 'flowId and phoneNumber are required' });
        return;
      }

      const flow = await storage.getIvrFlow(flowId, req.orgContext!.organizationId);
      if (!flow) {
        res.status(404).json({ error: 'Flow not found' });
        return;
      }

      if (!flow.studioFlowSid) {
        res.status(400).json({ error: 'Flow has no Studio Flow SID. Deploy the flow first.' });
        return;
      }

      console.log(`[Force Assign] Assigning Studio Flow ${flow.studioFlowSid} to ${phoneNumber}`);
      
      const phoneNumberSid = await twilioService.getPhoneNumberSidByNumber(phoneNumber);
      if (!phoneNumberSid) {
        res.status(404).json({ error: `Phone number ${phoneNumber} not found in Twilio account` });
        return;
      }

      console.log(`[Force Assign] Phone Number SID: ${phoneNumberSid}`);
      await twilioService.assignStudioFlowToNumber(phoneNumberSid, flow.studioFlowSid);
      
      console.log(`[Force Assign] Successfully assigned flow to number`);
      
      res.json({
        success: true,
        studioFlowSid: flow.studioFlowSid,
        phoneNumber,
        phoneNumberSid
      });
    } catch (error) {
      console.error('Error force-assigning Studio Flow:', error);
      res.status(500).json({ error: 'Failed to force-assign Studio Flow to phone number' });
    }
  });

  // AI-powered flow generation (with modify support)
  app.post("/api/ivr/flows/generate", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      if (!openai) {
        return res.status(503).json({ error: "AI flow generation is not configured on this deployment" });
      }
      const { description, mode = 'replace', currentFlow } = req.body;
      
      if (!description || typeof description !== 'string') {
        res.status(400).json({ error: 'Description is required' });
        return;
      }

      const isModifyMode = mode === 'modify' && currentFlow?.nodes && currentFlow?.edges;

      let systemPrompt: string;
      let userPrompt: string;

      if (isModifyMode) {
        systemPrompt = `You are an IVR (Interactive Voice Response) flow modifier. Based on user modification requests and the current flow state, generate a diff-style modification plan.

Available node types:
- start: Entry point (one per flow, no config needed)
- menu: Play prompt and collect digit input. Config: { prompt: string, options: [{ digit: string, label: string }], numDigits: 1, timeout: 5 }
- prompt: Play message and continue. Config: { message: string }
- forward: Transfer to phone number. Config: { phoneNumber: string }
- voicemail: Record voicemail. Config: { prompt: string }
- queue: Put in call queue. Config: { queueName: string, holdMusic?: string }
- directory: Dial by name directory. Config: { prompt: string, fallbackMessage: string }
- condition: Check condition and branch. Config: { field: string, operator: string, value: string }
- hangup: End call (no config needed)

Modification operations:
- createNodes: New nodes to add (with temporary IDs starting with "new_")
- updateNodes: Existing nodes to modify (using existing IDs, update only changed fields)
- deleteNodes: Node IDs to remove (will cascade delete connected edges)
- createEdges: New edges to add
- deleteEdges: Edge IDs to remove

IMPORTANT: Preserve node IDs where possible. Only use "new_" prefix for genuinely new nodes.

Return JSON with this exact structure:
{
  "createNodes": [
    { "id": "new_1", "nodeType": "menu", "label": "New Menu", "config": {...}, "positionX": 400, "positionY": 200 }
  ],
  "updateNodes": [
    { "id": "existing-node-id", "label": "Updated Label", "config": {...} }
  ],
  "deleteNodes": ["node-id-to-delete"],
  "createEdges": [
    { "sourceId": "new_1", "targetId": "existing-id", "label": "1" }
  ],
  "deleteEdges": ["edge-id-to-delete"]
}`;

        userPrompt = `Current flow state:
Nodes: ${JSON.stringify(currentFlow.nodes, null, 2)}
Edges: ${JSON.stringify(currentFlow.edges, null, 2)}

Modification request: ${description}`;
      } else {
        systemPrompt = `You are an IVR (Interactive Voice Response) flow designer. Based on user descriptions, generate a complete IVR flow structure with nodes and edges.

Available node types:
- start: Entry point (one per flow, no config needed)
- menu: Play prompt and collect digit input. Config: { prompt: string, options: [{ digit: string, label: string }], numDigits: 1, timeout: 5 }
- prompt: Play message and continue. Config: { message: string }
- forward: Transfer to phone number. Config: { phoneNumber: string }
- voicemail: Record voicemail. Config: { prompt: string }
- queue: Put in call queue. Config: { queueName: string, holdMusic?: string }
- directory: Dial by name directory. Config: { prompt: string, fallbackMessage: string }
- condition: Check condition and branch. Config: { field: string, operator: string, value: string }
- hangup: End call (no config needed)

Rules:
- Every flow MUST start with exactly one 'start' node
- Menu options should have digits (0-9, *, #)
- Each node needs a unique, descriptive label
- Position nodes in a clear left-to-right flow (start at x:100, y:200, increment x by 300 for each level)
- Connect nodes with edges (source -> target)
- Edge labels for menu options should match the digit (e.g., "1", "2")

Return JSON with this exact structure:
{
  "nodes": [
    { "nodeType": "start", "label": "Start", "config": {}, "positionX": 100, "positionY": 200 }
  ],
  "edges": [
    { "sourceLabel": "Start", "targetLabel": "Main Menu", "label": null }
  ]
}`;
        userPrompt = description;
      }

      const completion = await openai.chat.completions.create({
        model: "gpt-4o",
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: userPrompt }
        ],
        response_format: { type: "json_object" },
        temperature: 0.7,
      });

      const result = JSON.parse(completion.choices[0].message.content || '{}');
      
      if (isModifyMode) {
        // Validate modify response structure
        if (!result.createNodes && !result.updateNodes && !result.deleteNodes && 
            !result.createEdges && !result.deleteEdges) {
          res.status(500).json({ error: 'AI returned invalid modification structure' });
          return;
        }
        res.json({ ...result, mode: 'modify' });
      } else {
        // Validate replace response structure
        if (!result.nodes || !Array.isArray(result.nodes)) {
          res.status(500).json({ error: 'AI returned invalid flow structure' });
          return;
        }

        const nodeLabels = new Set(result.nodes.map((n: any) => n.label?.trim()));
        const edges = result.edges || [];
        
        for (const edge of edges) {
          if (!nodeLabels.has(edge.sourceLabel?.trim())) {
            console.error(`Invalid edge: source "${edge.sourceLabel}" not found in nodes`);
          }
          if (!nodeLabels.has(edge.targetLabel?.trim())) {
            console.error(`Invalid edge: target "${edge.targetLabel}" not found in nodes`);
          }
        }

        res.json({ ...result, mode: 'replace' });
      }
    } catch (error) {
      console.error('Error generating IVR flow:', error);
      res.status(500).json({ error: 'Failed to generate IVR flow' });
    }
  });

  // ===== IVR NODES =====

  // Create a new node
  app.post("/api/ivr/nodes", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertIvrNodeSchema.parse(req.body);
      const node = await storage.createIvrNode({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.json(node);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error creating IVR node:', error);
      res.status(500).json({ error: 'Failed to create IVR node' });
    }
  });

  // Update a node
  app.patch("/api/ivr/nodes/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      const data = insertIvrNodeSchema.partial().parse(req.body);
      const node = await storage.updateIvrNode(id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      
      if (!node) {
        res.status(404).json({ error: 'Node not found' });
        return;
      }

      res.json(node);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error updating IVR node:', error);
      res.status(500).json({ error: 'Failed to update IVR node' });
    }
  });

  // Delete a node
  app.delete("/api/ivr/nodes/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteIvrNode(id, req.orgContext!.organizationId);
      res.json({ success: true });
    } catch (error) {
      console.error('Error deleting IVR node:', error);
      res.status(500).json({ error: 'Failed to delete IVR node' });
    }
  });

  // ===== IVR EDGES =====

  // Create a new edge
  app.post("/api/ivr/edges", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const data = insertIvrEdgeSchema.parse(req.body);
      const edge = await storage.createIvrEdge({
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      res.json(edge);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error creating IVR edge:', error);
      res.status(500).json({ error: 'Failed to create IVR edge' });
    }
  });

  // Update an edge
  app.patch("/api/ivr/edges/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      const data = insertIvrEdgeSchema.partial().parse(req.body);
      const edge = await storage.updateIvrEdge(id, req.orgContext!.organizationId, {
        ...data,
        organizationId: req.orgContext!.organizationId
      });
      
      if (!edge) {
        res.status(404).json({ error: 'Edge not found' });
        return;
      }

      res.json(edge);
    } catch (error) {
      if (error instanceof z.ZodError) {
        return res.status(400).json({ error: error.errors });
      }
      console.error('Error updating IVR edge:', error);
      res.status(500).json({ error: 'Failed to update IVR edge' });
    }
  });

  // Delete an edge
  app.delete("/api/ivr/edges/:id", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteIvrEdge(id, req.orgContext!.organizationId);
      res.json({ success: true });
    } catch (error) {
      console.error('Error deleting IVR edge:', error);
      res.status(500).json({ error: 'Failed to delete IVR edge' });
    }
  });

  // ===== IVR FLOW VERSIONS =====

  // Get version history for a flow
  app.get("/api/ivr/flows/:flowId/versions", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { flowId } = req.params;
      const versions = await storage.getIvrFlowVersions(flowId, req.orgContext!.organizationId);
      res.json(versions);
    } catch (error) {
      console.error('Error fetching IVR flow versions:', error);
      res.status(500).json({ error: 'Failed to fetch IVR flow versions' });
    }
  });

  // Revert flow to a specific version
  app.post("/api/ivr/flows/versions/:versionId/revert", requireRole("platform_admin", "admin"), async (req, res) => {
    try {
      const { versionId } = req.params;
      const flow = await storage.revertToIvrFlowVersion(versionId, req.orgContext!.organizationId);
      
      if (!flow) {
        res.status(404).json({ error: 'Version not found' });
        return;
      }

      res.json(flow);
    } catch (error) {
      console.error('Error reverting IVR flow version:', error);
      res.status(500).json({ error: 'Failed to revert IVR flow version' });
    }
  });

  // ===== IVR WEBHOOKS (Twilio) =====

  // Webhook for handling IVR flow execution (initial call)
  app.post("/api/ivr/webhook/:flowId", async (req, res) => {
    try {
      const { flowId } = req.params;
      const { CallSid, From, To, Digits, SpeechResult } = req.body;

      console.log(`IVR webhook called for flow ${flowId}:`, { CallSid, From, To, Digits, SpeechResult });

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const twiml = await twimlGenerator.generateTwiML({
        flowId,
        userInput: Digits || SpeechResult,
        callSid: CallSid,
        from: From,
        to: To,
        baseUrl,
      });

      res.type('text/xml');
      res.send(twiml);
    } catch (error) {
      console.error('Error generating TwiML for webhook:', error);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>We encountered an error. Returning to the main menu.</Say>
  <Redirect>/api/ivr/webhook/${req.params.flowId}</Redirect>
</Response>`);
    }
  });

  // Webhook for handling menu selections
  app.post("/api/ivr/webhook/:flowId/:nodeId", async (req, res) => {
    try {
      const { flowId, nodeId } = req.params;
      const { CallSid, From, To, Digits, SpeechResult } = req.body;

      console.log(`IVR menu webhook called for flow ${flowId}, node ${nodeId}:`, { CallSid, From, To, Digits, SpeechResult });

      if (!Digits && !SpeechResult) {
        console.log('No input detected, redirecting to start of flow');
        res.type('text/xml');
        return res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>No input detected. Returning to the main menu.</Say>
  <Redirect>/api/ivr/webhook/${flowId}</Redirect>
</Response>`);
      }

      const baseUrl = `${req.protocol}://${req.get('host')}`;
      const twiml = await twimlGenerator.generateTwiML({
        flowId,
        currentNodeId: nodeId,
        userInput: Digits || SpeechResult,
        callSid: CallSid,
        from: From,
        to: To,
        baseUrl,
      });

      res.type('text/xml');
      res.send(twiml);
    } catch (error) {
      console.error('Error generating TwiML for menu webhook:', error);
      res.type('text/xml');
      res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>We encountered an error. Returning to the main menu.</Say>
  <Redirect>/api/ivr/webhook/${req.params.flowId}</Redirect>
</Response>`);
    }
  });

  // Recording callback endpoint - saves voicemails from IVR voicemail nodes
  app.post("/api/ivr/recording/:flowId/:nodeId", async (req, res) => {
    try {
      const { flowId, nodeId } = req.params;
      const { RecordingUrl, RecordingSid, RecordingDuration, RecordingStatus, TranscriptionText, TranscriptionStatus, From, To } = req.body;

      console.log(`[IVR Recording] Flow: ${flowId}, Node: ${nodeId}, Status: ${RecordingStatus}, Duration: ${RecordingDuration}`);

      // Only process completed recordings
      if (RecordingStatus && RecordingStatus !== 'completed') {
        console.log(`[IVR Recording] Ignoring non-completed status: ${RecordingStatus}`);
        return res.status(200).send('OK');
      }

      // Skip if no recording URL
      if (!RecordingUrl) {
        console.log(`[IVR Recording] No recording URL provided`);
        return res.status(200).send('OK');
      }

      // Validate RecordingSid is present (required field)
      if (!RecordingSid) {
        console.error(`[IVR Recording] Missing RecordingSid - cannot save voicemail`);
        return res.status(200).send('OK');
      }

      // Check for duplicate
      const existingVoicemail = await storage.getVoicemailByRecordingSid(RecordingSid);
      if (existingVoicemail) {
        console.log(`[IVR Recording] Duplicate recording ignored: ${RecordingSid}`);
        return res.status(200).send('OK');
      }

      // Look up the IVR flow to get organization context
      const flow = await storage.getIvrFlowById(flowId);
      if (!flow) {
        console.error(`[IVR Recording] Flow not found: ${flowId}`);
        return res.status(200).send('OK');
      }

      // Look up the IVR node to get voicemail box link
      const node = await storage.getIvrNodeById(nodeId);
      
      // Find voicemail box - check query param first, then node config, then reverse lookup
      let voicemailBoxId: string | null = null;
      
      // Priority 0: Check query parameter (from callback URL)
      const queryVoicemailBoxId = req.query.voicemailBoxId;
      if (queryVoicemailBoxId && typeof queryVoicemailBoxId === 'string') {
        voicemailBoxId = queryVoicemailBoxId;
        console.log(`[IVR Recording] Found voicemailBoxId in query param: ${voicemailBoxId}`);
      } else if (node) {
        // Priority 1: Check if voicemailBoxId is stored in node config
        const nodeConfig = node.config as { voicemailBoxId?: string } | null;
        if (nodeConfig?.voicemailBoxId) {
          voicemailBoxId = nodeConfig.voicemailBoxId;
          console.log(`[IVR Recording] Found voicemailBoxId in node config: ${voicemailBoxId}`);
        } else {
          // Priority 2: Reverse lookup - find box linked to this node
          const allBoxes = await storage.getVoicemailBoxes(flow.organizationId);
          const linkedBox = allBoxes.find(box => box.ivrNodeId === nodeId);
          if (linkedBox) {
            voicemailBoxId = linkedBox.id;
            console.log(`[IVR Recording] Found linked voicemail box: ${linkedBox.name} (${voicemailBoxId})`);
          }
        }
      }

      // Map transcription status
      let transcriptionStatusValue: 'pending' | 'in_progress' | 'completed' | 'failed' | 'disabled' = 'disabled';
      if (TranscriptionStatus) {
        const statusMap: Record<string, typeof transcriptionStatusValue> = {
          'in-progress': 'in_progress',
          'completed': 'completed',
          'failed': 'failed',
        };
        transcriptionStatusValue = statusMap[TranscriptionStatus] || 'pending';
      }

      // Save the voicemail
      try {
        const voicemail = await storage.createVoicemail({
          recordingSid: RecordingSid,
          recordingUrl: RecordingUrl,
          transcription: TranscriptionText || null,
          transcriptionStatus: transcriptionStatusValue,
          durationSeconds: RecordingDuration ? parseInt(RecordingDuration, 10) : null,
          fromNumber: From || 'Unknown',
          toNumber: To || 'Unknown',
          portalId: flow.portalId || null,
          organizationId: flow.organizationId,
          voicemailBoxId: voicemailBoxId,
        });

        console.log(`[IVR Recording] Voicemail saved: ${voicemail.id}, box: ${voicemailBoxId || 'General Inbox'}`);
      } catch (dbError) {
        console.error(`[IVR Recording] Database error saving voicemail (RecordingSid: ${RecordingSid}):`, dbError);
      }

      res.status(200).send('OK');
    } catch (error) {
      console.error('[IVR Recording] Error handling callback:', error);
      res.status(200).send('OK'); // Still return 200 to prevent Twilio retries
    }
  });

  // Voicemail callback endpoint (for Twilio Studio Record Voicemail widget)
  app.post("/api/voicemail/callback", async (req, res) => {
    console.log('📞 VOICEMAIL CALLBACK RECEIVED!');
    console.log('Request body:', JSON.stringify(req.body, null, 2));
    console.log('Request headers:', JSON.stringify(req.headers, null, 2));
    console.log('Request URL:', req.url);
    console.log('Request protocol:', req.protocol);
    console.log('Request host:', req.get('host'));
    
    try {
      // TEMPORARILY DISABLED: Signature validation for debugging
      // TODO: Re-enable after confirming callbacks are working
      /*
      const twilioAuthToken = process.env.TWILIO_AUTH_TOKEN;
      if (!twilioAuthToken) {
        console.error('CRITICAL: TWILIO_AUTH_TOKEN environment variable is not set');
        return res.status(500).send('Server configuration error');
      }

      const twilioSignature = req.headers['x-twilio-signature'] as string;
      const url = `${req.protocol}://${req.get('host')}${req.originalUrl}`;
      
      const rawBody = (req as any).rawBody;
      if (!rawBody) {
        console.error('Raw body not available for signature validation');
        return res.status(500).send('Server configuration error');
      }

      if (!twilio.validateRequest(
        twilioAuthToken,
        twilioSignature,
        url,
        rawBody.toString()
      )) {
        console.error('Invalid Twilio signature');
        return res.status(403).send('Forbidden');
      }
      */

      // Validate required parameters
      const { 
        RecordingUrl, 
        RecordingSid, 
        RecordingDuration, 
        TranscriptionText,
        CallSid,
        RecordingStatus
      } = req.body;

      if (!RecordingSid || !RecordingUrl) {
        console.error('Missing required parameters:', { RecordingSid, RecordingUrl });
        return res.status(400).send('Bad Request');
      }

      console.log(`Voicemail recording received:`, {
        RecordingUrl,
        RecordingSid,
        RecordingDuration,
        RecordingStatus,
        CallSid
      });

      // Fetch call details to get From/To numbers
      let fromNumber = 'unknown';
      let toNumber = 'unknown';
      
      if (CallSid) {
        try {
          const callDetails = await twilioService.getCallDetails(CallSid, { accountSid: req.body?.AccountSid });
          fromNumber = callDetails.from;
          toNumber = callDetails.to;
          console.log('Retrieved call details:', { from: fromNumber, to: toNumber });
        } catch (error) {
          console.warn('Could not fetch call details, using unknown for From/To:', error);
        }
      }

      // Look up number assignment to find organization context
      const numberAssignment = await storage.getNumberAssignmentByPhone(toNumber);
      if (!numberAssignment) {
        console.warn(`No number assignment found for ${toNumber}`);
        return res.status(200).send('OK');
      }

      // Check if voicemail already exists (idempotency for Twilio retries)
      const existingVoicemail = await storage.getVoicemailByRecordingSid(RecordingSid);
      if (existingVoicemail) {
        console.log(`Voicemail ${RecordingSid} already exists, skipping duplicate`);
        return res.status(200).send('OK');
      }

      // Determine portalId and userId from membership context
      let portalId: string | null = null;
      let userId: string | null = null;

      if (numberAssignment.membershipId) {
        // Get portal user mapping directly for this membership (more efficient)
        const portalUser = await storage.getPortalUserByMembership(numberAssignment.membershipId);
        
        if (portalUser) {
          portalId = portalUser.portalId;
          userId = portalUser.internalUserId;
        }
      }

      // Create voicemail record
      await storage.createVoicemail({
        recordingSid: RecordingSid,
        fromNumber: fromNumber,
        toNumber: toNumber,
        organizationId: numberAssignment.organizationId,
        portalId: portalId,
        userId: userId,
        recordingUrl: RecordingUrl,
        transcription: TranscriptionText || null,
        durationSeconds: RecordingDuration ? parseInt(RecordingDuration) : null,
        timestamp: new Date(),
      });

      console.log(`Voicemail stored successfully for organization ${numberAssignment.organizationId}`);
      res.status(200).send('OK');
    } catch (error) {
      console.error('Error handling voicemail callback:', error);
      res.status(500).send('Error');
    }
  });

  // Twilio Call Status Callback Webhook (new standardized webhook endpoint)
  // Saves to call_logs table with org_id from phone number lookup
  app.post("/webhooks/twilio/status", async (req, res) => {
    try {
      const { CallSid, CallStatus, CallDuration, RecordingUrl, From, To, Direction } = req.body;

      // Check if call log already exists (for idempotency)
      let existingLog = await storage.getCallLogByCallSid(CallSid);

      if (existingLog) {
        // Parse CallDuration safely (avoid NaN)
        const parsedDuration = CallDuration ? parseInt(CallDuration, 10) : null;
        const safeDuration = (parsedDuration !== null && Number.isFinite(parsedDuration)) ? parsedDuration : null;
        
        // Update existing call log with latest status and duration
        await storage.updateCallLog(CallSid, {
          callStatus: CallStatus,
          callDuration: safeDuration,
          recordingUrl: RecordingUrl || existingLog.recordingUrl,
        });
        
        console.log(`Updated call log for CallSid: ${CallSid}`);
      } else {
        // Honor org_id from phone number lookup
        // Try BOTH From and To to find our Twilio number (handles all scenarios):
        // - Inbound: our number is typically To
        // - Outbound: our number is typically From
        // - Bridge legs/terminal callbacks: can be either
        // This ensures we never drop calls regardless of Direction value
        let numberAssignment = await storage.getNumberAssignmentByPhone(From);
        if (!numberAssignment) {
          numberAssignment = await storage.getNumberAssignmentByPhone(To);
        }
        
        if (!numberAssignment) {
          console.warn(`No number assignment found for From: ${From} or To: ${To}, cannot create call log`);
          return res.sendStatus(200);
        }

        // Determine portalId and userId from membership context
        let portalId: string | null = null;
        let userId: string | null = null;

        if (numberAssignment.membershipId) {
          const portalUser = await storage.getPortalUserByMembership(numberAssignment.membershipId);
          
          if (portalUser) {
            portalId = portalUser.portalId;
            userId = portalUser.internalUserId;
          }
        }

        // Parse CallDuration safely (avoid NaN)
        const parsedDuration = CallDuration ? parseInt(CallDuration, 10) : null;
        const safeDuration = (parsedDuration !== null && Number.isFinite(parsedDuration)) ? parsedDuration : null;

        // Create new call log with organization context from phone number
        await storage.createCallLog({
          callSid: CallSid,
          callStatus: CallStatus,
          callDuration: safeDuration,
          recordingUrl: RecordingUrl || null,
          fromNumber: From || '',
          toNumber: To || '',
          direction: Direction || null,
          organizationId: numberAssignment.organizationId,
          portalId: portalId,
          userId: userId,
          timestamp: new Date(),
        });

        console.log(`Created call log for CallSid: ${CallSid}, org: ${numberAssignment.organizationId}`);
      }

      res.sendStatus(200);
    } catch (error) {
      console.error('Error handling call status webhook:', error);
      res.sendStatus(200);
    }
  });

  // Twilio Recording Callback Webhook (for call recording URLs)
  // This webhook is called when a call recording is available
  app.post("/webhooks/twilio/recording", async (req, res) => {
    try {
      const { CallSid, RecordingUrl, RecordingSid, RecordingDuration } = req.body;

      console.log(`Recording callback received for CallSid: ${CallSid}, RecordingUrl: ${RecordingUrl}`);

      // Find existing call log
      const existingLog = await storage.getCallLogByCallSid(CallSid);

      if (existingLog) {
        // Update call log with recording URL
        await storage.updateCallLog(CallSid, {
          recordingUrl: RecordingUrl,
        });
        console.log(`Updated call log with recording URL for CallSid: ${CallSid}`);
      } else {
        console.warn(`No call log found for CallSid: ${CallSid}, cannot update recording URL`);
      }

      res.sendStatus(200);
    } catch (error) {
      console.error('Error handling recording webhook:', error);
      res.sendStatus(200);
    }
  });

  // ===== VOICEMAIL BOXES API =====
  
  // Get all voicemail boxes for the organization
  app.get("/api/voicemail-boxes", requireRole("platform_admin", "admin", "salesperson"), async (req: any, res) => {
    try {
      const { organizationId, membershipId, role } = req.orgContext!;
      const boxType = req.query.boxType as string | undefined;
      
      // Platform admins with "ALL" org need to fetch boxes across all orgs
      if (organizationId === "ALL" && role === "platform_admin") {
        const allOrgs = await storage.getAllOrganizations();
        const allBoxes = [];
        for (const org of allOrgs) {
          const orgBoxes = await storage.getVoicemailBoxes(org.id, boxType);
          allBoxes.push(...orgBoxes);
        }
        return res.json(allBoxes);
      }
      
      const boxes = await storage.getVoicemailBoxes(organizationId, boxType);
      res.json(boxes);
    } catch (error) {
      console.error("Error fetching voicemail boxes:", error);
      res.status(500).json({ error: "Failed to fetch voicemail boxes" });
    }
  });

  // Get voicemail boxes the current user can access
  app.get("/api/voicemail-boxes/mine", requireRole("platform_admin", "admin", "salesperson"), async (req: any, res) => {
    try {
      const { organizationId, membershipId, role } = req.orgContext!;
      
      // Platform admins with "ALL" org - return empty since personal boxes require specific org
      if (organizationId === "ALL" && role === "platform_admin") {
        return res.json([]);
      }
      
      const boxes = await storage.getMyVoicemailBoxes(membershipId, organizationId);
      res.json(boxes);
    } catch (error) {
      console.error("Error fetching user voicemail boxes:", error);
      res.status(500).json({ error: "Failed to fetch voicemail boxes" });
    }
  });

  // Get a specific voicemail box
  app.get("/api/voicemail-boxes/:id", requireRole("platform_admin", "admin", "salesperson"), async (req: any, res) => {
    try {
      const { organizationId, role } = req.orgContext!;
      
      // Platform admins with "ALL" can access any box (pass null to skip org check)
      if (organizationId === "ALL" && role === "platform_admin") {
        const box = await storage.getVoicemailBoxById(req.params.id);
        if (!box) {
          return res.status(404).json({ error: "Voicemail box not found" });
        }
        return res.json(box);
      }
      
      const box = await storage.getVoicemailBox(req.params.id, organizationId);
      if (!box) {
        return res.status(404).json({ error: "Voicemail box not found" });
      }
      res.json(box);
    } catch (error) {
      console.error("Error fetching voicemail box:", error);
      res.status(500).json({ error: "Failed to fetch voicemail box" });
    }
  });

  // Create a voicemail box (admin only)
  app.post("/api/voicemail-boxes", requireRole("platform_admin", "admin"), async (req: any, res) => {
    try {
      const { organizationId, role } = req.orgContext!;
      
      // Platform admins must select a specific org to create boxes
      if (organizationId === "ALL") {
        return res.status(400).json({ error: "Please select a specific organization to create a voicemail box" });
      }
      
      const box = await storage.createVoicemailBox({
        ...req.body,
        organizationId,
      });
      res.status(201).json(box);
    } catch (error) {
      console.error("Error creating voicemail box:", error);
      res.status(500).json({ error: "Failed to create voicemail box" });
    }
  });

  // Update a voicemail box
  app.patch("/api/voicemail-boxes/:id", requireRole("platform_admin", "admin"), async (req: any, res) => {
    try {
      const { organizationId, role } = req.orgContext!;
      
      // Platform admins with "ALL" can update any box
      if (organizationId === "ALL" && role === "platform_admin") {
        const existingBox = await storage.getVoicemailBoxById(req.params.id);
        if (!existingBox) {
          return res.status(404).json({ error: "Voicemail box not found" });
        }
        const box = await storage.updateVoicemailBox(req.params.id, existingBox.organizationId, req.body);
        return res.json(box);
      }
      
      const box = await storage.updateVoicemailBox(req.params.id, organizationId, req.body);
      if (!box) {
        return res.status(404).json({ error: "Voicemail box not found" });
      }
      res.json(box);
    } catch (error) {
      console.error("Error updating voicemail box:", error);
      res.status(500).json({ error: "Failed to update voicemail box" });
    }
  });

  // Delete a voicemail box
  app.delete("/api/voicemail-boxes/:id", requireRole("platform_admin", "admin"), async (req: any, res) => {
    try {
      const { organizationId, role } = req.orgContext!;
      
      // Platform admins with "ALL" can delete any box
      if (organizationId === "ALL" && role === "platform_admin") {
        const existingBox = await storage.getVoicemailBoxById(req.params.id);
        if (!existingBox) {
          return res.status(404).json({ error: "Voicemail box not found" });
        }
        await storage.deleteVoicemailBox(req.params.id, existingBox.organizationId);
        return res.status(204).send();
      }
      
      await storage.deleteVoicemailBox(req.params.id, organizationId);
      res.status(204).send();
    } catch (error) {
      console.error("Error deleting voicemail box:", error);
      res.status(500).json({ error: "Failed to delete voicemail box" });
    }
  });

  // Get voicemails in a specific box
  app.get("/api/voicemail-boxes/:id/voicemails", requireRole("platform_admin", "admin", "salesperson"), async (req: any, res) => {
    try {
      const { organizationId, role } = req.orgContext!;
      const includeDeleted = req.query.includeDeleted === 'true';
      
      // Platform admins with "ALL" can view voicemails in any box
      if (organizationId === "ALL" && role === "platform_admin") {
        const existingBox = await storage.getVoicemailBoxById(req.params.id);
        if (!existingBox) {
          return res.status(404).json({ error: "Voicemail box not found" });
        }
        const voicemails = await storage.getVoicemailsByBox(req.params.id, existingBox.organizationId, includeDeleted);
        const enrichedVoicemails = await enrichVoicemailsWithContacts(voicemails, existingBox.organizationId);
        
        // Disable caching to ensure enriched data is always fresh
        res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
        res.set('Pragma', 'no-cache');
        res.set('Expires', '0');
        res.set('Vary', '*');
        res.set('Surrogate-Control', 'no-store');
        return res.json(enrichedVoicemails);
      }
      
      const voicemails = await storage.getVoicemailsByBox(req.params.id, organizationId, includeDeleted);
      const enrichedVoicemails = await enrichVoicemailsWithContacts(voicemails, organizationId);
      
      // Disable caching to ensure enriched data is always fresh
      res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private, max-age=0');
      res.set('Pragma', 'no-cache');
      res.set('Expires', '0');
      res.set('Vary', '*');
      res.set('Surrogate-Control', 'no-store');
      res.json(enrichedVoicemails);
    } catch (error) {
      console.error("Error fetching voicemails for box:", error);
      res.status(500).json({ error: "Failed to fetch voicemails" });
    }
  });

  // Soft delete a voicemail
  app.delete("/api/voicemails/:id", requireRole("platform_admin", "admin", "salesperson"), async (req: any, res) => {
    try {
      const { organizationId, membershipId, role } = req.orgContext!;
      
      // Platform admins with "ALL" need special handling
      if (organizationId === "ALL" && role === "platform_admin") {
        const voicemail = await storage.softDeleteVoicemailById(req.params.id, membershipId);
        if (!voicemail) {
          return res.status(404).json({ error: "Voicemail not found" });
        }
        return res.json(voicemail);
      }
      
      const voicemail = await storage.softDeleteVoicemail(req.params.id, organizationId, membershipId);
      if (!voicemail) {
        return res.status(404).json({ error: "Voicemail not found" });
      }
      res.json(voicemail);
    } catch (error) {
      console.error("Error deleting voicemail:", error);
      res.status(500).json({ error: "Failed to delete voicemail" });
    }
  });

  // Preview TwiML for a flow (for testing)
  app.get("/api/ivr/preview/:flowId", async (req, res) => {
    try {
      const { flowId } = req.params;

      const twiml = await twimlGenerator.generateTwiML({
        flowId,
        from: '+15555551234',
        to: '+15555555678',
      });

      res.type('text/xml');
      res.send(twiml);
    } catch (error) {
      console.error('Error generating TwiML preview:', error);
      res.status(500).json({ error: 'Failed to generate TwiML preview' });
    }
  });

  // Temporary file download routes
  // Start retry service
  retryService.start();

  const httpServer = createServer(app);
  
  // Initialize WebSocket notification service
  wsNotificationService.initialize(httpServer);
  
  return httpServer;
}
