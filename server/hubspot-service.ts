import type { Portal } from "@shared/schema";
import { hubspotAuthService } from './hubspot-auth-service';
import { db } from './db';
import { portals } from '@shared/schema';
import { eq } from 'drizzle-orm';
import { generatePhoneVariants } from './phone-utils';
import { setTimeout as delay } from "node:timers/promises";

export interface HubSpotContact {
  id: string;
  properties: {
    phone?: string;
    mobilephone?: string;
    hubspot_owner_id?: string;
    firstname?: string;
    lastname?: string;
    email?: string;
    company?: string;
  };
}

export class HubSpotService {
  private contactCreationLocks = new Map<string, Promise<HubSpotContact | null>>();

  private async makeRequest(
    portal: Portal,
    endpoint: string,
    options: RequestInit = {},
    retryOnAuth: boolean = true,
    rateLimitRetries: number = 3
  ): Promise<any> {
    const baseUrl = 'https://api.hubapi.com';
    const url = `${baseUrl}${endpoint}`;
    
    options.signal?.throwIfAborted();
    const accessToken = await hubspotAuthService.getValidToken(portal);
    options.signal?.throwIfAborted();
    
    const headers = {
      'Authorization': `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...options.headers,
    };

    const response = await fetch(url, {
      ...options,
      headers,
    });

    if (response.status === 429 && rateLimitRetries > 0) {
      const retryAfter = response.headers.get('Retry-After');
      const waitMs = retryAfter ? parseInt(retryAfter) * 1000 : Math.min(1000 * (4 - rateLimitRetries), 3000);
      console.log(`[HubSpot] Rate limited on ${endpoint}, waiting ${waitMs}ms before retry (${rateLimitRetries} retries left)`);
      await delay(waitMs, undefined, { signal: options.signal ?? undefined });
      return this.makeRequest(portal, endpoint, options, retryOnAuth, rateLimitRetries - 1);
    }

    if (response.status === 401 && retryOnAuth && portal.refreshToken) {
      console.log(`Got 401 for portal ${portal.name}, refreshing token and retrying...`);
      try {
        const refreshedPortal = await db.select().from(portals).where(eq(portals.id, portal.id)).then(rows => rows[0]);
        if (!refreshedPortal) {
          throw new Error('Portal not found after 401');
        }
        await hubspotAuthService.refreshToken(refreshedPortal);
        
        const updatedPortal = await db.select().from(portals).where(eq(portals.id, portal.id)).then(rows => rows[0]);
        if (!updatedPortal) {
          throw new Error('Portal not found after token refresh');
        }
        return this.makeRequest(updatedPortal, endpoint, options, false);
      } catch (error) {
        console.error(`Failed to refresh token for portal ${portal.name}:`, error);
        throw new Error(`HubSpot API error: ${response.status} ${response.statusText}`);
      }
    }

    if (!response.ok) {
      const errorBody = await response.text();
      console.error(`HubSpot API error details: ${errorBody}`);
      throw new Error(`HubSpot API error: ${response.status} ${response.statusText}`);
    }

    return response.json();
  }

  async getOwners(portal: Portal): Promise<any[]> {
    try {
      const result = await this.makeRequest(
        portal,
        '/crm/v3/owners?limit=500'
      );

      return result.results || [];
    } catch (error) {
      console.error(`Error fetching owners from portal ${portal.name}:`, error);
      throw error;
    }
  }

  async getContactLists(portal: Portal): Promise<any[]> {
    try {
      let allLists: any[] = [];
      let offset = 0;
      const pageSize = 250;
      let hasMore = true;

      while (hasMore) {
        const result = await this.makeRequest(
          portal,
          '/crm/v3/lists/search',
          {
            method: 'POST',
            body: JSON.stringify({
              count: pageSize,
              offset: offset
            })
          }
        );

        const lists = result.lists || [];
        allLists = allLists.concat(lists);
        
        offset += lists.length;
        hasMore = lists.length === pageSize && offset < (result.total || 10000);
      }
      
      console.log(`[HubSpot Lists] Fetched ${allLists.length} total lists for portal ${portal.name}`);
      
      const contactLists = allLists.filter((list: any) => list.objectTypeId === "0-1");
      
      const formattedLists = contactLists.map((list: any) => {
        const sizeFromProps = list.additionalProperties?.hs_list_size;
        const listSize = list.size || (sizeFromProps ? parseInt(sizeFromProps, 10) : 0) || 0;
        
        return {
          listId: list.listId || list.id?.toString(),
          name: list.name,
          processingType: list.processingType,
          listSize: listSize,
        };
      });
      
      formattedLists.sort((a: any, b: any) => a.name.localeCompare(b.name));
      
      console.log(`[HubSpot Lists] Found ${formattedLists.length} contact lists for ${portal.name}:`, formattedLists.slice(0, 5).map((l: any) => l.name));
      
      return formattedLists;
    } catch (error) {
      console.error(`Error fetching contact lists from portal ${portal.name}:`, error);
      throw error;
    }
  }

  async getListContacts(portal: Portal, listId: string, limit: number = 100): Promise<HubSpotContact[]> {
    try {
      // Use memberships endpoint - returns recordIds that we need to fetch
      const result = await this.makeRequest(
        portal,
        `/crm/v3/lists/${listId}/memberships?limit=${limit}`
      );

      // memberships returns { results: [{ recordId: "123" }, ...] }
      return (result.results || []).map((m: any) => ({ id: m.recordId || m.id }));
    } catch (error) {
      console.error(`Error fetching contacts from list ${listId}:`, error);
      throw error;
    }
  }

  async getListContactsWithProperties(portal: Portal, listId: string, properties: string[], limit: number = 1000): Promise<HubSpotContact[]> {
    try {
      // Use the list memberships endpoint (v3 format)
      // The endpoint is /crm/v3/lists/{listId}/memberships
      console.log(`[HubSpot Lists] Fetching memberships for list ${listId}`);
      
      const listResult = await this.makeRequest(
        portal,
        `/crm/v3/lists/${listId}/memberships?limit=${Math.min(limit, 100)}`
      );

      // memberships endpoint returns { results: [{ recordId: "123" }, ...], paging: ... }
      const contactIds = (listResult.results || []).map((m: any) => m.recordId?.toString() || m.id?.toString());
      
      console.log(`[HubSpot Lists] Found ${contactIds.length} contact IDs in list ${listId}`);
      
      if (contactIds.length === 0) {
        return [];
      }

      // Then batch fetch contacts with properties
      const batchSize = 100;
      const contacts: HubSpotContact[] = [];

      for (let i = 0; i < contactIds.length; i += batchSize) {
        const batch = contactIds.slice(i, i + batchSize);
        
        const batchResult = await this.makeRequest(
          portal,
          '/crm/v3/objects/contacts/batch/read',
          {
            method: 'POST',
            body: JSON.stringify({
              inputs: batch.map((id: string) => ({ id })),
              properties: properties.length > 0 ? properties : ['firstname', 'lastname', 'email', 'phone', 'mobilephone', 'company']
            })
          }
        );

        contacts.push(...(batchResult.results || []));
      }

      console.log(`[HubSpot Lists] Retrieved ${contacts.length} contacts with properties`);
      return contacts;
    } catch (error) {
      console.error(`Error fetching contacts with properties from list ${listId}:`, error);
      throw error;
    }
  }

  async listRecentContacts(
    portal: Portal,
    limit: number = 50,
    allowedOwnerIds?: string[]
  ): Promise<HubSpotContact[]> {
    try {
      const searchPayload: any = {
        filterGroups: [],
        properties: ['firstname', 'lastname', 'email', 'phone', 'mobilephone', 'company', 'hubspot_owner_id', 'lastmodifieddate'],
        limit: limit,
        sorts: [
          {
            propertyName: 'lastmodifieddate',
            direction: 'DESCENDING'
          }
        ]
      };

      // Apply owner ID filtering if provided (for team-based security)
      if (allowedOwnerIds && allowedOwnerIds.length > 0) {
        searchPayload.filterGroups = [{
          filters: allowedOwnerIds.map(ownerId => ({
            propertyName: 'hubspot_owner_id',
            operator: 'EQ',
            value: ownerId
          }))
        }];
      }

      const result = await this.makeRequest(
        portal,
        '/crm/v3/objects/contacts/search',
        {
          method: 'POST',
          body: JSON.stringify(searchPayload)
        }
      );

      return result.results || [];
    } catch (error) {
      console.error(`Error listing recent contacts in portal ${portal.name}:`, error);
      throw error;
    }
  }

  async searchContactsByText(
    portal: Portal, 
    query: string, 
    limit: number = 20, 
    allowedOwnerIds?: string[]
  ): Promise<HubSpotContact[]> {
    try {
      const trimmedQuery = query.trim();
      
      if (!trimmedQuery) {
        return [];
      }
      
      // Use HubSpot's native query parameter for better text search results
      // This searches across all default searchable properties and ranks results by relevance
      const searchPayload: any = {
        query: trimmedQuery,
        properties: ['phone', 'mobilephone', 'hubspot_owner_id', 'firstname', 'lastname', 'email', 'company'],
        limit
      };

      // Apply owner ID filtering if provided (for team-based security)
      if (allowedOwnerIds && allowedOwnerIds.length > 0) {
        searchPayload.filterGroups = [{
          filters: [{
            propertyName: 'hubspot_owner_id',
            operator: 'IN',
            values: allowedOwnerIds
          }]
        }];
      }

      console.log(`HubSpot search query="${trimmedQuery}" (with owner filter=${!!allowedOwnerIds})`);

      const result = await this.makeRequest(
        portal,
        '/crm/v3/objects/contacts/search',
        {
          method: 'POST',
          body: JSON.stringify(searchPayload)
        }
      );

      console.log(`HubSpot search found ${result.results?.length || 0} contacts for "${trimmedQuery}"`);

      const contacts = result.results || [];
      return contacts.map((contact: any) => ({
        ...contact,
        url: `https://app.hubspot.com/contacts/${portal.hubspotPortalId}/contact/${contact.id}`
      }));
    } catch (error) {
      console.error(`Error searching contacts in portal ${portal.name}:`, error);
      throw error;
    }
  }

  async searchContactByPhone(
    portal: Portal,
    phoneNumber: string,
    options: { signal?: AbortSignal; throwOnError?: boolean } = {},
  ): Promise<HubSpotContact | null> {
    try {
      const normalizedPhone = this.normalizePhoneNumber(phoneNumber);
      
      // Generate multiple phone format variants for search
      // HubSpot tokenizes by punctuation, so "206.555.0199" becomes tokens ["206", "555", "0199"]
      // We need to search with formats that match how HubSpot stores them
      const phoneVariants = generatePhoneVariants(normalizedPhone).filter(value => value.trim());
      if (!phoneVariants.length) return null;
      console.log(`[HubSpot] Searching for phone ${phoneNumber} with variants:`, phoneVariants);
      
      // Build filter groups staying within HubSpot's max of 5 filterGroups.
      // All variants are searched on 'phone'. Only the first two (formatted + 10-digit)
      // are also searched on 'mobilephone' so we stay at exactly 5 groups:
      //   variant[0] on phone, variant[0] on mobilephone,
      //   variant[1] on phone, variant[1] on mobilephone,
      //   variant[2] on phone only (the 11-digit E.164 variant)
      const filterGroups: any[] = [];
      phoneVariants.forEach((variant, idx) => {
        filterGroups.push({
          filters: [{ propertyName: 'phone', operator: 'CONTAINS_TOKEN', value: variant }]
        });
        if (idx < 2) {
          filterGroups.push({
            filters: [{ propertyName: 'mobilephone', operator: 'CONTAINS_TOKEN', value: variant }]
          });
        }
      });
      
      const searchPayload = {
        filterGroups,
        properties: ['phone', 'mobilephone', 'hubspot_owner_id', 'firstname', 'lastname', 'email', 'company', 'hs_object_id', 'hs_searchable_calculated_name'],
        limit: 1
      };

      const result = await this.makeRequest(
        portal,
        '/crm/v3/objects/contacts/search',
        {
          method: 'POST',
          signal: options.signal,
          body: JSON.stringify(searchPayload)
        }
      );

      if (result.results && result.results.length > 0) {
        const contact = result.results[0];
        contact.url = `https://app.hubspot.com/contacts/${portal.hubspotPortalId}/contact/${contact.id}`;
        console.log(`[HubSpot] Found contact: ${contact.properties?.firstname} ${contact.properties?.lastname} for ${phoneNumber}`);
        return contact;
      }

      console.log(`[HubSpot] No contact found for ${phoneNumber}`);
      return null;
    } catch (error) {
      if (options.throwOnError) throw error;
      console.error(`Error searching contact in portal ${portal.name}:`, error);
      return null;
    }
  }

  async createEngagement(
    portal: Portal,
    contactId: string,
    engagementType: 'CALL' | 'NOTE',
    properties: any
  ): Promise<any> {
    try {
      const payload = {
        properties,
        associations: [
          {
            to: { id: contactId },
            types: [
              {
                associationCategory: 'HUBSPOT_DEFINED',
                associationTypeId: engagementType === 'CALL' ? 194 : 202
              }
            ]
          }
        ]
      };

      const objectType = engagementType === 'CALL' ? 'calls' : 'notes';
      return await this.makeRequest(
        portal,
        `/crm/v3/objects/${objectType}`,
        {
          method: 'POST',
          body: JSON.stringify(payload)
        }
      );
    } catch (error) {
      console.error(`Error creating ${engagementType} engagement:`, error);
      throw error;
    }
  }

  /** Twilio call status ("no-answer") -> HubSpot hs_call_status ("NO_ANSWER"). */
  private static toHubSpotCallStatus(status: string): string {
    return status.toUpperCase().replace(/-/g, '_');
  }

  async createCallEngagement(
    portal: Portal,
    contactId: string,
    callData: {
      duration: number;
      fromNumber: string;
      toNumber: string;
      recordingUrl?: string;
      status: string;
      direction: 'INBOUND' | 'OUTBOUND';
    }
  ): Promise<any> {
    const properties = {
      // Required by HubSpot: without it the call is rejected (VALIDATION_ERROR).
      hs_timestamp: new Date().toISOString(),
      hs_call_title: `${callData.direction} call - ${callData.fromNumber}`,
      hs_call_body: `Call from ${callData.fromNumber} to ${callData.toNumber}`,
      hs_call_duration: callData.duration * 1000,
      hs_call_from_number: callData.fromNumber,
      hs_call_to_number: callData.toNumber,
      hs_call_status: HubSpotService.toHubSpotCallStatus(callData.status),
      hs_call_direction: callData.direction,
      hs_call_recording_url: callData.recordingUrl || '',
    };

    return this.createEngagement(portal, contactId, 'CALL', properties);
  }

  /** Fill in an engagement HubSpot's calling widget created for us. */
  async updateCallEngagement(
    portal: Portal,
    engagementId: string,
    callData: {
      duration: number;
      fromNumber: string;
      toNumber: string;
      recordingUrl?: string;
      status: string;
    }
  ): Promise<any> {
    const properties: Record<string, string | number> = {
      hs_call_duration: callData.duration * 1000,
      hs_call_from_number: callData.fromNumber,
      hs_call_to_number: callData.toNumber,
      hs_call_status: HubSpotService.toHubSpotCallStatus(callData.status),
    };
    if (callData.recordingUrl) {
      properties.hs_call_recording_url = callData.recordingUrl;
    }
    return this.makeRequest(portal, `/crm/v3/objects/calls/${encodeURIComponent(engagementId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ properties }),
    });
  }

  private dispositionCache = new Map<string, { at: number; byLabel: Record<string, string> }>();

  /** HubSpot's standard call-outcome ids, used if the dispositions API fails. */
  private static readonly DEFAULT_DISPOSITIONS: Record<string, string> = {
    'busy': '9d9162e7-6cf3-4944-bf63-4dff82258764',
    'connected': 'f240bbac-87c9-4f6e-bf70-924b57d47db7',
    'left live message': 'a4c4c377-d246-4b32-a13b-75a56a4cd0ff',
    'left voicemail': 'b2cf5968-551e-4856-9783-52b3da59a7d0',
    'no answer': '73a0d17f-1163-4015-bdd5-ec830791da20',
    'wrong number': '17b47fee-58de-441e-a44c-c6300d46f273',
  };

  /** Nuage Call outcome -> HubSpot "Call outcome" label. */
  private static readonly OUTCOME_LABELS: Record<string, string> = {
    CONNECTED: 'connected',
    LEFT_VOICEMAIL: 'left voicemail',
    LEFT_LIVE_MESSAGE: 'left live message',
    NO_ANSWER: 'no answer',
    BUSY: 'busy',
    WRONG_NUMBER: 'wrong number',
    SCHEDULED_CALLBACK: 'connected',
    NOT_INTERESTED: 'connected',
    QUALIFIED: 'connected',
  };

  /** Resolve a Nuage Call outcome to the portal's hs_call_disposition id. */
  async resolveCallDisposition(portal: Portal, outcome: string): Promise<string | undefined> {
    const label = HubSpotService.OUTCOME_LABELS[outcome];
    if (!label) return undefined;
    const cached = this.dispositionCache.get(portal.id);
    let byLabel = cached && Date.now() - cached.at < 6 * 60 * 60 * 1000 ? cached.byLabel : undefined;
    if (!byLabel) {
      try {
        const list = await this.makeRequest(portal, '/calling/v1/dispositions');
        byLabel = {};
        for (const d of Array.isArray(list) ? list : []) {
          if (d?.id && d?.label) byLabel[String(d.label).toLowerCase()] = String(d.id);
        }
        this.dispositionCache.set(portal.id, { at: Date.now(), byLabel });
      } catch (err: any) {
        console.warn('[HubSpot] Could not load call dispositions:', err?.message);
        byLabel = {};
      }
    }
    return byLabel[label] || HubSpotService.DEFAULT_DISPOSITIONS[label];
  }

  /** Set the outcome (and optional notes) on a call HubSpot already logged. */
  async setCallOutcome(portal: Portal, engagementId: string, outcome: string, notes?: string): Promise<any> {
    const properties: Record<string, any> = {};
    const disposition = await this.resolveCallDisposition(portal, outcome);
    if (disposition) properties.hs_call_disposition = disposition;
    if (notes && notes.trim()) properties.hs_call_body = notes.trim();
    if (!Object.keys(properties).length) return null;
    return this.makeRequest(portal, `/crm/v3/objects/calls/${encodeURIComponent(engagementId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ properties }),
    });
  }

  async logCallDisposition(
    portal: Portal,
    callData: {
      contactId?: string;
      phoneNumber: string;
      duration: number;
      outcome: string;
      notes?: string;
    }
  ): Promise<any> {
    try {
      // Map outcome values to HubSpot call statuses
      // Valid HubSpot statuses: BUSY, CALLING_CRM_USER, CANCELED, COMPLETED, CONNECTING, FAILED, IN_PROGRESS, MISSED, NO_ANSWER, QUEUED, RINGING, HOLD
      const statusMap: Record<string, string> = {
        'CONNECTED': 'COMPLETED',
        'LEFT_VOICEMAIL': 'COMPLETED',  // Voicemail counts as completed call
        'NO_ANSWER': 'NO_ANSWER',
        'BUSY': 'BUSY',
        'WRONG_NUMBER': 'FAILED',
        'SCHEDULED_CALLBACK': 'COMPLETED',
        'NOT_INTERESTED': 'COMPLETED',
        'QUALIFIED': 'COMPLETED'
      };

      const outcomeDescriptions: Record<string, string> = {
        'CONNECTED': 'Connected - Spoke with contact',
        'LEFT_VOICEMAIL': 'Left Voicemail',
        'NO_ANSWER': 'No Answer',
        'BUSY': 'Busy',
        'WRONG_NUMBER': 'Wrong Number',
        'SCHEDULED_CALLBACK': 'Scheduled Callback',
        'NOT_INTERESTED': 'Not Interested',
        'QUALIFIED': 'Qualified Lead'
      };

      const hs_call_status = statusMap[callData.outcome] || 'COMPLETED';
      const outcomeDescription = outcomeDescriptions[callData.outcome] || callData.outcome;
      
      // Build call body with outcome and notes
      let callBody = `Outcome: ${outcomeDescription}`;
      if (callData.notes) {
        callBody += `\n\nNotes: ${callData.notes}`;
      }
      callBody += `\n\nPhone: ${callData.phoneNumber}`;
      callBody += `\nDuration: ${Math.floor(callData.duration / 60)}:${String(callData.duration % 60).padStart(2, '0')}`;

      const properties = {
        hs_call_title: `Outbound Call - ${outcomeDescription}`,
        hs_call_body: callBody,
        hs_call_duration: callData.duration * 1000, // HubSpot expects milliseconds
        hs_call_to_number: callData.phoneNumber,
        hs_call_status: hs_call_status,
        hs_call_direction: 'OUTBOUND',
        hs_timestamp: Date.now()
      } as Record<string, any>;
      const disposition = await this.resolveCallDisposition(portal, callData.outcome);
      if (disposition) properties.hs_call_disposition = disposition;

      // Check if we have a valid numeric contact ID (not 'deep-link' or empty)
      const hasValidContactId = callData.contactId && 
        callData.contactId !== 'deep-link' && 
        /^\d+$/.test(callData.contactId);

      // If we have a valid contact ID, create engagement with association
      if (hasValidContactId) {
        return this.createEngagement(portal, callData.contactId!, 'CALL', properties);
      }
      
      // Otherwise, create call without association
      console.log('Creating call without contact association (no valid contactId)');
      return await this.makeRequest(
        portal,
        '/crm/v3/objects/calls',
        {
          method: 'POST',
          body: JSON.stringify({ properties })
        }
      );
    } catch (error) {
      console.error('Error logging call disposition:', error);
      throw error;
    }
  }

  async createSmsNote(
    portal: Portal,
    contactId: string,
    smsData: {
      body: string;
      fromNumber: string;
      toNumber: string;
      direction: 'INBOUND' | 'OUTBOUND';
    }
  ): Promise<any> {
    const properties = {
      hs_note_body: `SMS ${smsData.direction}: ${smsData.body}\n\nFrom: ${smsData.fromNumber}\nTo: ${smsData.toNumber}`,
      hs_timestamp: Date.now(),
    };

    return this.createEngagement(portal, contactId, 'NOTE', properties);
  }

  async createContact(
    portal: Portal,
    data: {
      phone: string;
      firstname?: string;
      lastname?: string;
      email?: string;
    }
  ): Promise<HubSpotContact> {
    try {
      const properties: any = {
        phone: data.phone,
      };

      if (data.firstname) properties.firstname = data.firstname;
      if (data.lastname) properties.lastname = data.lastname;
      if (data.email) properties.email = data.email;

      const result = await this.makeRequest(
        portal,
        '/crm/v3/objects/contacts',
        {
          method: 'POST',
          body: JSON.stringify({ properties })
        }
      );

      return result;
    } catch (error) {
      console.error(`Error creating contact in portal ${portal.name}:`, error);
      throw error;
    }
  }

  async getOrCreateContactByPhone(
    portal: Portal,
    phone: string
  ): Promise<HubSpotContact | null> {
    const lockKey = `${portal.id}:${this.normalizePhoneNumber(phone)}`;
    
    const existingLock = this.contactCreationLocks.get(lockKey);
    if (existingLock) {
      console.log(`[HubSpot] Waiting for existing contact creation for ${phone}`);
      return existingLock;
    }
    
    const contactPromise = this.doGetOrCreateContact(portal, phone);
    this.contactCreationLocks.set(lockKey, contactPromise);
    
    try {
      const result = await contactPromise;
      return result;
    } finally {
      setTimeout(() => {
        this.contactCreationLocks.delete(lockKey);
      }, 5000);
    }
  }

  private async doGetOrCreateContact(
    portal: Portal,
    phone: string
  ): Promise<HubSpotContact | null> {
    try {
      const existingContact = await this.searchContactByPhone(portal, phone);
      if (existingContact) {
        console.log(`[HubSpot] Contact already exists for ${phone}: ${existingContact.id}`);
        return existingContact;
      }
      
      console.log(`[HubSpot] Creating new contact for ${phone}`);
      const newContact = await this.createContact(portal, { phone });
      return newContact;
    } catch (error: any) {
      if (error.message?.includes('409') || error.message?.includes('CONFLICT')) {
        console.log(`[HubSpot] Conflict creating contact for ${phone}, retrying search...`);
        await new Promise(resolve => setTimeout(resolve, 1000));
        return this.searchContactByPhone(portal, phone);
      }
      throw error;
    }
  }

  async getContactProperties(portal: Portal): Promise<any[]> {
    try {
      const result = await this.makeRequest(
        portal,
        '/crm/v3/properties/contacts'
      );

      return result.results || [];
    } catch (error) {
      console.error(`Error fetching contact properties from portal ${portal.name}:`, error);
      throw error;
    }
  }

  private normalizePhoneNumber(phone: string): string {
    return phone.replace(/[^\d]/g, '');
  }
}

export const hubspotService = new HubSpotService();
