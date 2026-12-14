import { storage } from "./storage";
import { hubspotService } from "./hubspot-service";
import { twimlGenerator } from "./twiml-generator";
import type { Portal, NumberAssignment, User, PortalUser } from "@shared/schema";

export interface RoutingContext {
  fromNumber: string;
  toNumber: string;
  portal: Portal | null;
  contact: any | null;
  assignedUser: User | null;
  assignedMembership: { id: string; authUserId: string } | null;
  hubspotOwnerId: string | null;
  isTeamNumber: boolean;
  numberAssignment: NumberAssignment | null;
  organizationId: string | null;
  forwardingPhoneNumber: string | null;
  forwardingAlertsEnabled: boolean;
  userEmail: string | null;
}

export class RoutingService {
  async determineRoutingContext(
    fromNumber: string,
    toNumber: string
  ): Promise<RoutingContext> {
    const context: RoutingContext = {
      fromNumber: this.normalizePhone(fromNumber),
      toNumber: this.normalizePhone(toNumber),
      portal: null,
      contact: null,
      assignedUser: null,
      assignedMembership: null,
      hubspotOwnerId: null,
      isTeamNumber: false,
      numberAssignment: null,
      organizationId: null,
      forwardingPhoneNumber: null,
      forwardingAlertsEnabled: true,
      userEmail: null,
    };

    // Get ALL number assignments for this phone number across ALL organizations
    const numberAssignments = await storage.getNumberAssignmentsByPhone(context.toNumber);
    
    if (!numberAssignments || numberAssignments.length === 0) {
      console.warn(`No number assignments found for ${context.toNumber}`);
      return context;
    }

    // Use first assignment for basic context
    const primaryAssignment = numberAssignments[0];
    context.numberAssignment = primaryAssignment;
    context.isTeamNumber = primaryAssignment.isTeamNumber;
    context.organizationId = primaryAssignment.organizationId || null;

    // Get ALL unique organization IDs from number assignments
    // This handles multi-org numbers (same phone assigned to multiple orgs/brands)
    const uniqueOrgIds = Array.from(new Set(numberAssignments.map(na => na.organizationId).filter(Boolean))) as string[];
    
    // Get ALL portals across ALL assigned organizations
    const allPortals: Portal[] = [];
    for (const orgId of uniqueOrgIds) {
      const orgPortals = await storage.getPortals(orgId);
      allPortals.push(...orgPortals);
    }
    
    // Get unique brands from all number assignments
    const assignedBrands = Array.from(new Set(numberAssignments.map(na => na.brand)));
    
    // Filter to portals that match the assigned brands
    const targetPortals = allPortals.filter(p => assignedBrands.includes(p.name));

    console.log(`[Routing] Multi-org search: ${uniqueOrgIds.length} orgs, ${allPortals.length} total portals, ${targetPortals.length} matching brands: ${assignedBrands.join(', ')}`);

    if (targetPortals.length === 0) {
      console.warn(`No portals found for brands: ${assignedBrands.join(', ')}`);
      return context;
    }

    // Search for contact across ALL assigned portals (across all orgs)
    let foundContact = null;
    let foundPortal = null;

    for (const portal of targetPortals) {
      if (!portal.accessToken) {
        console.warn(`Portal ${portal.name} has no access token, skipping`);
        continue;
      }

      try {
        const contact = await hubspotService.searchContactByPhone(portal, context.fromNumber);
        if (contact) {
          foundContact = contact;
          foundPortal = portal;
          // Do NOT override context.organizationId here — the conversation must stay
          // in the org that owns the Twilio number (set from numberAssignment above).
          // foundPortal is tracked separately for CRM logging only.
          console.log(`✅ Contact found in portal: ${portal.name} (org: ${portal.organizationId}), conversation org stays: ${context.organizationId}`);
          break; // Found the contact, stop searching
        }
      } catch (error) {
        console.error(`Error searching portal ${portal.name}:`, error);
      }
    }

    // If contact not found, use the phone number's assigned portal as the primary fallback
    // This ensures that calls/SMS on a number are always logged to the correct HubSpot portal
    if (!foundPortal) {
      // Primary fallback: Use the portal that matches the primary number assignment's brand
      // This is the most deterministic choice - the number was assigned to a specific brand/portal
      const primaryBrand = primaryAssignment.brand;
      const brandPortal = targetPortals.find(p => p.name === primaryBrand && p.accessToken);
      
      if (brandPortal) {
        foundPortal = brandPortal;
        context.organizationId = brandPortal.organizationId;
        console.log(`⚠️ Contact not found, using phone number's assigned portal: ${foundPortal.name}`);
      } else {
        // Secondary fallback: Try to find a portal marked as primary within the brand-assigned targetPortals
        const primaryTargetPortal = targetPortals.find(p => p.isPrimary && p.accessToken);
        
        if (primaryTargetPortal) {
          foundPortal = primaryTargetPortal;
          context.organizationId = primaryTargetPortal.organizationId;
          console.log(`⚠️ Contact not found, using primary portal from assigned brands: ${foundPortal.name}`);
        } else {
          // Tertiary fallback: first portal in targetPortals that has an access token
          foundPortal = targetPortals.find(p => p.accessToken) || null;
          
          if (foundPortal) {
            context.organizationId = foundPortal.organizationId;
            console.log(`⚠️ Contact not found, using first available portal from assigned brands: ${foundPortal.name}`);
          } else {
            console.error(`⚠️ No fallback portal available - no portals with access tokens found in assigned brands: ${assignedBrands.join(', ')}`);
            return context;
          }
        }
      }
    }

    context.portal = foundPortal;
    context.contact = foundContact;

    // Get the number assignment for this specific brand/portal
    const brandAssignment = numberAssignments.find(na => na.brand === foundPortal.name) || primaryAssignment;

    // CRITICAL: sync context.numberAssignment and organizationId to the brand-resolved assignment.
    // primaryAssignment (set above from the first DB row) may belong to a different org than
    // the portal where we found the contact. If we leave context.numberAssignment pointing at
    // the wrong org's row, SMS forwarding will look up that org's membership settings (which may
    // have forwarding disabled) and conversations will be created in the wrong organization.
    context.numberAssignment = brandAssignment;
    context.isTeamNumber = brandAssignment.isTeamNumber;
    if (brandAssignment.organizationId) {
      context.organizationId = brandAssignment.organizationId;
    }

    if (foundContact) {
      const ownerIdFromContact = foundContact.properties.hubspot_owner_id;
      
      if (ownerIdFromContact) {
        context.hubspotOwnerId = ownerIdFromContact;
        
        const portalUsers = await storage.getPortalUsers(context.organizationId!);
        const mapping = portalUsers.find(
          pu => pu.portalId === foundPortal.id && pu.hubspotOwnerId === ownerIdFromContact
        );
        
        if (mapping && mapping.membershipId) {
          // Always set assignedMembership for SMS forwarding
          const membershipForMapping = await storage.getMembershipById(mapping.membershipId);
          if (membershipForMapping && membershipForMapping.authUserId) {
            context.assignedMembership = { id: membershipForMapping.id, authUserId: membershipForMapping.authUserId };
          }
          
          const portalUser = await storage.getPortalUserByMembership(mapping.membershipId);
          if (portalUser && portalUser.internalUserId) {
            const user = await storage.getUser(portalUser.internalUserId, context.organizationId!);
            context.assignedUser = user || null;
            // Get forwarding number, alerts setting, and email for call routing
            context.forwardingPhoneNumber = portalUser.forwardingPhoneNumber || null;
            context.forwardingAlertsEnabled = portalUser.forwardingAlertsEnabled ?? true;
            context.userEmail = user?.email || null;
          } else if (mapping.membershipId) {
            // Fallback: use membershipId to find auth user when internalUserId is null
            console.log('[Routing] No internalUserId, using membershipId to find auth user');
            const membership = await storage.getMembershipById(mapping.membershipId);
            if (membership && membership.authUserId) {
              context.assignedMembership = { id: membership.id, authUserId: membership.authUserId };
              const authUser = await storage.getAuthUser(membership.authUserId);
              if (authUser) {
                const displayName = authUser.firstName && authUser.lastName 
                  ? `${authUser.firstName} ${authUser.lastName}` 
                  : (authUser.email || '').split('@')[0];
                context.assignedUser = {
                  id: authUser.id,
                  email: authUser.email || '',
                  name: displayName,
                  role: membership.role,
                  organizationId: context.organizationId!,
                  createdAt: authUser.createdAt,
                } as any;
                context.userEmail = authUser.email || null;
                context.forwardingPhoneNumber = portalUser?.forwardingPhoneNumber || null;
                context.forwardingAlertsEnabled = portalUser?.forwardingAlertsEnabled ?? true;
                console.log(`[Routing] Found user via membership: ${authUser.email}`);
              }
            }
          }
        }
      }
    }

    // Fall back to number assignment's user if:
    // 1. It's not a team number
    // 2. The number has a membershipId assigned
    // 3. We don't already have an assigned user (from HubSpot owner mapping)
    // For phone calls, we ALWAYS want to route to the number's assigned user if available,
    // even if the contact has a HubSpot owner we couldn't map
    const contactHasOwner = foundContact?.properties?.hubspot_owner_id;
    
    if (!context.isTeamNumber && brandAssignment.membershipId && !context.assignedUser) {
      // Set assignedMembership early - we'll look up the authUserId later
      const membershipForContext = await storage.getMembershipById(brandAssignment.membershipId);
      if (membershipForContext && membershipForContext.authUserId) {
        context.assignedMembership = { id: membershipForContext.id, authUserId: membershipForContext.authUserId };
      }
      
      // First try to find portal_user by membership
      const portalUser = await storage.getPortalUserByMembership(brandAssignment.membershipId);
      if (portalUser && portalUser.internalUserId) {
        const assignedUser = await storage.getUser(portalUser.internalUserId, context.organizationId!);
        if (assignedUser) {
          context.assignedUser = assignedUser;
          // Get forwarding number, alerts setting, and email for call routing
          context.forwardingPhoneNumber = portalUser.forwardingPhoneNumber || null;
          context.forwardingAlertsEnabled = portalUser.forwardingAlertsEnabled ?? true;
          context.userEmail = assignedUser.email || null;
          
          const portalUsers = await storage.getPortalUsers(context.organizationId!);
          const mapping = portalUsers.find(
            pu => pu.portalId === foundPortal.id && pu.membershipId === brandAssignment.membershipId
          );
          
          if (mapping) {
            context.hubspotOwnerId = mapping.hubspotOwnerId;
          }
        }
      }
      
      // If no portal_user found, try to get user directly from organization_membership
      if (!context.assignedUser) {
        console.log('[Routing] No portal_user found, trying organization_membership lookup');
        const membership = await storage.getMembershipById(brandAssignment.membershipId);
        console.log('[Routing] Found membership:', membership?.id, 'authUserId:', membership?.authUserId);
        if (membership && membership.authUserId) {
          // Look up auth_user (not the old users table)
          const authUser = await storage.getAuthUser(membership.authUserId);
          console.log('[Routing] Found auth user:', authUser?.email);
          if (authUser) {
            // Create a minimal User-like object for the routing context
            const displayName = authUser.firstName && authUser.lastName 
              ? `${authUser.firstName} ${authUser.lastName}` 
              : (authUser.email || '').split('@')[0];
            context.assignedUser = {
              id: authUser.id,
              email: authUser.email || '',
              name: displayName,
              role: membership.role,
              organizationId: context.organizationId!,
              createdAt: authUser.createdAt,
            } as any;
            context.userEmail = authUser.email || null;
            // Get forwarding number and alerts setting from portal_user (it exists but has null internalUserId)
            if (portalUser) {
              context.forwardingPhoneNumber = portalUser.forwardingPhoneNumber || null;
              context.forwardingAlertsEnabled = portalUser.forwardingAlertsEnabled ?? true;
            }
            console.log(`[Routing] Found user from org membership: ${authUser.email}, forwarding: ${context.forwardingPhoneNumber || 'none'}`);
          }
        }
      }
    } else if (contactHasOwner && !context.assignedUser) {
      // Contact has an owner but we couldn't map them to a user
      // Log a warning so admins know they need to set up the portal user mapping
      console.warn(`[Routing] Contact has HubSpot owner ${contactHasOwner} but no portal user mapping exists. Message will be unassigned.`);
    }

    return context;
  }

  async lookupContactAcrossPortals(phoneNumber: string, organizationId: string): Promise<{
    portal: Portal | null;
    contact: any | null;
  }> {
    const portals = await storage.getPortals(organizationId);
    const normalizedPhone = this.normalizePhone(phoneNumber);

    for (const portal of portals) {
      if (!portal.accessToken) {
        continue;
      }

      try {
        const contact = await hubspotService.searchContactByPhone(portal, normalizedPhone);
        if (contact) {
          return { portal, contact };
        }
      } catch (error) {
        console.error(`Error searching portal ${portal.name}:`, error);
      }
    }

    return { portal: null, contact: null };
  }

  async generateTwiMLForCall(context: RoutingContext): Promise<string> {
    if (!context.portal) {
      return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>We're sorry, but this number is not configured. Please contact support.</Say>
  <Hangup/>
</Response>`;
    }

    // Check for IVR flow linked to this phone number
    const ivrFlow = await storage.getIvrFlowByPhoneNumber(context.toNumber);
    if (ivrFlow && ivrFlow.status === 'published') {
      console.log(`[Routing] Using IVR flow "${ivrFlow.name}" for ${context.toNumber}`);
      try {
        const twiml = await twimlGenerator.generateTwiML({
          flowId: ivrFlow.id,
          from: context.fromNumber,
          to: context.toNumber,
        });
        return twiml;
      } catch (error) {
        console.error(`[Routing] IVR flow error:`, error);
        // Fall through to default routing if IVR fails
      }
    }

    if (context.isTeamNumber) {
      // Add action URL to handle queue timeout and route to voicemail
      const queueName = `team-queue-${context.portal.name}`;
      return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Say>You have reached ${context.portal.name}. Please wait while we connect you to our team.</Say>
  <Dial timeout="30" action="/voice/queue-fallback?portalId=${context.portal.id}&amp;portalName=${encodeURIComponent(context.portal.name)}&amp;organizationId=${context.organizationId}">
    <Queue>${queueName}</Queue>
  </Dial>
</Response>`;
    }

    // CRITICAL FIX: For voice calls, ALWAYS route to the phone number owner, 
    // NOT the HubSpot contact owner. This is the definitive routing for voice.
    if (context.numberAssignment?.membershipId) {
      // Use the NUMBER ASSIGNMENT OWNER's forwarding settings
      let numberOwnerForwarding: string | null = null;
      let numberOwnerAlertsEnabled = true;
      let numberOwnerCellOnlyMode = false;
      
      const numberOwnerMembershipId = context.numberAssignment.membershipId;
      console.log(`[TwiML] Looking up forwarding for number owner membership: ${numberOwnerMembershipId}`);
      console.log(`[TwiML] Called number: ${context.toNumber}, HubSpot contact owner (ignored for voice): ${context.hubspotOwnerId || 'none'}`);
      
      // Look up portal_user for the number assignment's membership
      const numberOwnerPortalUser = await storage.getPortalUserByMembership(numberOwnerMembershipId);
      if (numberOwnerPortalUser) {
        numberOwnerForwarding = numberOwnerPortalUser.forwardingPhoneNumber || null;
        numberOwnerAlertsEnabled = numberOwnerPortalUser.forwardingAlertsEnabled ?? true;
        numberOwnerCellOnlyMode = numberOwnerPortalUser.cellOnlyMode ?? false;
        console.log(`[TwiML] ✅ Found portal_user for number owner: forwarding=${numberOwnerForwarding || 'none'}, alerts=${numberOwnerAlertsEnabled}, cellOnlyMode=${numberOwnerCellOnlyMode}`);
      } else {
        console.log(`[TwiML] ⚠️ No portal_user found for number owner membership ${numberOwnerMembershipId}`);
      }
      
      // If Cell Only Mode is enabled and we have a forwarding number, dial cell directly
      if (numberOwnerCellOnlyMode && numberOwnerForwarding) {
        console.log(`[TwiML] 📱 Cell Only Mode enabled - dialing cell directly: ${numberOwnerForwarding}`);
        return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="30" callerId="${context.fromNumber}" action="/voice/dial-fallback?portalId=${context.portal.id}">
    <Number>${numberOwnerForwarding}</Number>
  </Dial>
</Response>`;
      }
      
      // Build forwarding param using number owner's settings ONLY
      const forwardingParam = numberOwnerForwarding 
        ? `&amp;forwardingNumber=${encodeURIComponent(numberOwnerForwarding)}&amp;alertsEnabled=${numberOwnerAlertsEnabled ? '1' : '0'}`
        : '';
      
      // Use membership ID-based identity to match the softphone registration
      const clientIdentity = `user_${numberOwnerMembershipId}`;
      
      console.log(`[TwiML] Routing voice call to client: ${clientIdentity}, fallback forwarding: ${numberOwnerForwarding || 'team queue'}`);
      
      // No "connecting" announcement - just ring through directly for personal feel
      // Reduced timeout from 20s to 15s to ensure cell forwarding starts faster
      return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="15" action="/voice/dial-fallback?portalId=${context.portal.id}${forwardingParam}">
    <Client>${clientIdentity}</Client>
  </Dial>
</Response>`;
    }
    
    // Fallback: number has no membership assigned - check if we have an assigned user from HubSpot
    if (context.assignedUser) {
      console.log(`[TwiML] Number has no membership, using HubSpot owner: ${context.assignedUser.email}`);
      const forwardingParam = context.forwardingPhoneNumber 
        ? `&amp;forwardingNumber=${encodeURIComponent(context.forwardingPhoneNumber)}&amp;alertsEnabled=${context.forwardingAlertsEnabled ? '1' : '0'}`
        : '';
      
      // Use assignedMembership for client identity if available
      const clientIdentity = context.assignedMembership?.id 
        ? `user_${context.assignedMembership.id}` 
        : `user_${context.assignedUser.id}`;
      
      // No "connecting" announcement - just ring through directly for personal feel
      // Reduced timeout from 20s to 15s to ensure cell forwarding starts faster
      return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="15" action="/voice/dial-fallback?portalId=${context.portal.id}${forwardingParam}">
    <Client>${clientIdentity}</Client>
  </Dial>
</Response>`;
    }

    // Default fallback to team queue - brief message only when no specific person is assigned
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Dial timeout="30" action="/voice/queue-fallback?portalId=${context.portal.id}&amp;portalName=${encodeURIComponent(context.portal.name)}&amp;organizationId=${context.organizationId}">
    <Queue>team-queue-${context.portal.name}</Queue>
  </Dial>
</Response>`;
  }

  private normalizePhone(phone: string): string {
    let normalized = phone.replace(/[^\d+]/g, '');
    
    if (normalized.startsWith('+1') && normalized.length === 12) {
      return normalized;
    }
    if (normalized.startsWith('1') && normalized.length === 11) {
      return `+${normalized}`;
    }
    if (normalized.length === 10) {
      return `+1${normalized}`;
    }
    
    return normalized.startsWith('+') ? normalized : `+${normalized}`;
  }
}

export const routingService = new RoutingService();
