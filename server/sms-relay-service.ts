import { twilioService } from './twilio-service';
import { storage } from './storage';
import { hubspotService } from './hubspot-service';

// Send from whichever Twilio account (parent or org subaccount) owns the number.
const clientFor = (from: string) => {
  const client = twilioService.getClientForNumber(from);
  if (!client) throw new Error('Twilio client not initialized');
  return client;
};

interface ContactInfo {
  name: string | null;
  company: string | null;
}

export class SmsRelayService {
  private formatRelayMessage(contactInfo: ContactInfo, originalMessage: string): string {
    const name = contactInfo.name || 'Unknown';
    const company = contactInfo.company ? ` (${contactInfo.company})` : '';
    
    return `[Nuage] ${name}${company}: ${originalMessage}`;
  }

  async forwardSmsToUser(params: {
    fromNumber: string;
    toNumber: string;
    messageBody: string;
    membershipId: string;
    forwardToNumber: string;
    conversationId: string;
    organizationId: string;
    portalId?: string | null;
  }): Promise<boolean> {
    try {
      const { fromNumber, toNumber, messageBody, membershipId, forwardToNumber, conversationId, organizationId, portalId } = params;
      
      let contactInfo: ContactInfo = { name: null, company: null };
      
      // First, try to get the contact name from the conversation (already stored)
      try {
        const conversation = await storage.getConversation(conversationId, organizationId);
        if (conversation?.contactName) {
          contactInfo.name = conversation.contactName;
          console.log('[SmsRelay] Using stored contact name:', contactInfo.name);
        }
      } catch (error) {
        console.error('[SmsRelay] Error fetching conversation:', error);
      }
      
      // Then try to get more info from HubSpot (may include company)
      // Use cross-portal lookup to find contact in any connected portal
      let foundContact = false;
      
      // First try the provided portal
      if (portalId && !foundContact) {
        try {
          const portal = await storage.getPortalById(portalId);
          if (portal?.accessToken) {
            const contact = await hubspotService.searchContactByPhone(portal, fromNumber);
            if (contact) {
              const firstName = contact.properties?.firstname || '';
              const lastName = contact.properties?.lastname || '';
              const company = contact.properties?.company || '';
              const fullName = [firstName, lastName].filter(Boolean).join(' ');
              if (fullName) {
                contactInfo.name = fullName;
              }
              if (company) {
                contactInfo.company = company;
              }
              foundContact = true;
              console.log('[SmsRelay] Found HubSpot contact info:', contactInfo);
            }
          }
        } catch (error) {
          console.error('[SmsRelay] Error fetching contact info from HubSpot:', error);
        }
      }
      
      // Cross-portal fallback: search all portals where toNumber is assigned
      if (!foundContact) {
        try {
          const allAssignments = await storage.getNumberAssignmentsByPhone(toNumber);
          const orgIds = Array.from(new Set(allAssignments.map(a => a.organizationId).filter((id): id is string => id !== null)));
          
          for (const orgId of orgIds) {
            if (foundContact) break;
            const orgPortals = await storage.getPortals(orgId);
            
            for (const portal of orgPortals) {
              if (foundContact) break;
              if (portalId && portal.id === portalId) continue; // Already checked
              if (!portal.accessToken) continue;
              
              try {
                const contact = await hubspotService.searchContactByPhone(portal, fromNumber);
                if (contact) {
                  const firstName = contact.properties?.firstname || '';
                  const lastName = contact.properties?.lastname || '';
                  const company = contact.properties?.company || '';
                  const fullName = [firstName, lastName].filter(Boolean).join(' ');
                  if (fullName) {
                    contactInfo.name = fullName;
                  }
                  if (company) {
                    contactInfo.company = company;
                  }
                  foundContact = true;
                  console.log(`[SmsRelay] Found contact in ${portal.name} (cross-portal):`, contactInfo);
                }
              } catch (error) {
                // Continue searching other portals
              }
            }
          }
        } catch (error) {
          console.error('[SmsRelay] Error in cross-portal contact lookup:', error);
        }
      }

      const relayMessage = this.formatRelayMessage(contactInfo, messageBody);

      await clientFor(toNumber).messages.create({
        body: relayMessage,
        from: toNumber,
        to: forwardToNumber,
        statusCallback: `${process.env.BASE_URL || 'http://localhost:5000'}/sms/status`,
      });

      await storage.upsertSmsRelayMapping({
        membershipId,
        userPersonalPhone: forwardToNumber,
        contactPhone: fromNumber,
        ourNumber: toNumber,
        conversationId,
        organizationId,
      });

      console.log(`[SmsRelay] Forwarded SMS from ${fromNumber} to user at ${forwardToNumber}`);
      return true;
    } catch (error) {
      console.error('[SmsRelay] Error forwarding SMS:', error);
      return false;
    }
  }

  async handleRelayReply(params: {
    fromNumber: string;
    toNumber: string;
    messageBody: string;
  }): Promise<{
    success: boolean;
    contactPhone?: string;
    ourNumber?: string;
    organizationId?: string;
    conversationId?: string;
    messageSid?: string;
  }> {
    try {
      const { fromNumber, toNumber, messageBody } = params;

      const mapping = await storage.getSmsRelayMapping(fromNumber, toNumber);
      
      if (!mapping) {
        console.log(`[SmsRelay] No relay mapping found for ${fromNumber} -> ${toNumber}`);
        return { success: false };
      }

      const sentMessage = await clientFor(mapping.ourNumber).messages.create({
        body: messageBody,
        from: mapping.ourNumber,
        to: mapping.contactPhone,
        statusCallback: `${process.env.BASE_URL || 'http://localhost:5000'}/sms/status`,
      });

      console.log(`[SmsRelay] Sent relay reply from ${mapping.ourNumber} to ${mapping.contactPhone}`);
      
      return {
        success: true,
        contactPhone: mapping.contactPhone,
        ourNumber: mapping.ourNumber,
        organizationId: mapping.organizationId,
        conversationId: mapping.conversationId,
        messageSid: sentMessage.sid,
      };
    } catch (error) {
      console.error('[SmsRelay] Error handling relay reply:', error);
      return { success: false };
    }
  }

  async isRelayReply(fromNumber: string, toNumber: string): Promise<boolean> {
    const mapping = await storage.getSmsRelayMapping(fromNumber, toNumber);
    return !!mapping;
  }
}

export const smsRelayService = new SmsRelayService();
