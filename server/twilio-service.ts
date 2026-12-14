import twilio from 'twilio';
import { getOrgSubaccount, getOrgIdForNumber, getOrgIdForAccountSid, subaccountClient, ensureOrgSubaccount, orgUsesSubaccount, rememberNumber, forgetNumber, baseUrl } from './twilio-subaccounts';

interface TwilioPhoneNumber {
  phoneNumber: string;
  friendlyName: string;
  capabilities: {
    voice: boolean;
    SMS: boolean;
    MMS: boolean;
  };
}

// Map org IDs to their env-var credential prefix.
// Add a new entry here whenever an org gets its own Twilio account.
const ORG_TWILIO_ENV_PREFIX: Record<string, string> = {
  '1b9e8e44-c898-4242-8216-d5931e155492': 'AIPP', // AI Project Partners
};

class TwilioService {
  private client: twilio.Twilio | null = null;

  constructor() {
    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const authToken = process.env.TWILIO_AUTH_TOKEN;

    if (accountSid && authToken) {
      this.client = twilio(accountSid, authToken);
    } else {
      console.warn('Twilio credentials not configured');
    }
  }

  isConfigured(): boolean {
    return this.client !== null;
  }

  /**
   * Create a Twilio client with custom credentials for per-org subaccount validation
   */
  createClientWithCredentials(accountSid: string, authToken: string): twilio.Twilio {
    return twilio(accountSid, authToken);
  }

  /**
   * Test Twilio credentials by fetching account info and phone numbers
   * Can be used to validate either master account or subaccount credentials
   */
  async testCredentials(accountSid: string, authToken: string): Promise<{ valid: boolean; error?: string; accountName?: string; phoneCount?: number }> {
    try {
      const testClient = twilio(accountSid, authToken);
      
      // Test credentials by fetching account info
      console.log('Testing Twilio credentials for account:', accountSid);
      const account = await testClient.api.accounts(accountSid).fetch();
      console.log('Account fetch successful:', account.friendlyName);
      
      // Fetch phone numbers to verify full access
      const numbers = await testClient.incomingPhoneNumbers.list({ limit: 10 });
      console.log(`Found ${numbers.length} phone numbers for subaccount`);
      
      return {
        valid: true,
        accountName: account.friendlyName,
        phoneCount: numbers.length,
      };
    } catch (error) {
      console.error('Twilio credential validation failed:', error);
      const errorMessage = error instanceof Error ? error.message : 'Unknown error';
      return {
        valid: false,
        error: errorMessage,
      };
    }
  }

  /**
   * Get the master account client (or null if not configured)
   */
  getMasterClient(): twilio.Twilio | null {
    return this.client;
  }

  /**
   * Get a Twilio client scoped to a specific organization.
   * Checks for org-specific env vars (e.g. AIPP_TWILIO_ACCOUNT_SID) first,
   * then falls back to the shared master account.
   */
  getClientByOrgId(orgId: string): twilio.Twilio | null {
    const sub = getOrgSubaccount(orgId);
    if (sub) return subaccountClient(sub.accountSid);
    const prefix = ORG_TWILIO_ENV_PREFIX[orgId];
    if (prefix) {
      const accountSid = process.env[`${prefix}_TWILIO_ACCOUNT_SID`];
      const authToken = process.env[`${prefix}_TWILIO_AUTH_TOKEN`];
      if (accountSid && authToken) {
        console.log(`[Twilio] Using dedicated account for org ${orgId} (${prefix})`);
        return twilio(accountSid, authToken);
      }
      console.warn(`[Twilio] Org ${orgId} has env prefix ${prefix} but credentials not set — falling back to master`);
    }
    return this.client;
  }

  /** Client for the account that owns this phone number. */
  getClientForNumber(phone: string | null | undefined): twilio.Twilio | null {
    const orgId = getOrgIdForNumber(phone);
    return orgId ? this.getClientByOrgId(orgId) : this.client;
  }

  /** Client for an org (if known), else the account that sent a webhook, else the parent. */
  private clientFor(hint?: { orgId?: string | null; accountSid?: string | null }): twilio.Twilio | null {
    if (hint?.orgId) return this.getClientByOrgId(hint.orgId);
    const orgId = getOrgIdForAccountSid(hint?.accountSid);
    return orgId ? this.getClientByOrgId(orgId) : this.client;
  }

  /**
   * List phone numbers for a specific org — uses that org's own Twilio account if configured.
   */
  async getIncomingPhoneNumbersByOrgId(orgId: string): Promise<TwilioPhoneNumber[]> {
    const client = this.getClientByOrgId(orgId);
    if (!client) throw new Error('Twilio client not available for this organization');

    const prefix = ORG_TWILIO_ENV_PREFIX[orgId];
    const accountSid = prefix
      ? process.env[`${prefix}_TWILIO_ACCOUNT_SID`]
      : process.env.TWILIO_ACCOUNT_SID;

    console.log(`[Twilio] Fetching numbers for org ${orgId} (account: ${accountSid})`);
    const numbers = await client.incomingPhoneNumbers.list({ limit: 100 });
    return numbers.map(n => ({
      phoneNumber: n.phoneNumber,
      friendlyName: n.friendlyName,
      capabilities: { voice: n.capabilities.voice ?? false, SMS: n.capabilities.sms ?? false, MMS: n.capabilities.mms ?? false },
    }));
  }

  /**
   * Search available numbers for a specific org's Twilio account.
   */
  async searchAvailableNumbersByOrgId(orgId: string, areaCode?: string, country = 'US'): Promise<TwilioPhoneNumber[]> {
    const client = this.getClientByOrgId(orgId);
    if (!client) throw new Error('Twilio client not available for this organization');

    const searchParams: any = { limit: 20 };
    if (areaCode) searchParams.areaCode = areaCode;

    const numbers = await client.availablePhoneNumbers(country).local.list(searchParams);
    return numbers.map(n => ({
      phoneNumber: n.phoneNumber,
      friendlyName: n.friendlyName || n.phoneNumber,
      capabilities: { voice: n.capabilities.voice ?? false, SMS: n.capabilities.sms ?? false, MMS: n.capabilities.mms ?? false },
    }));
  }

  /**
   * Purchase a phone number on a specific org's Twilio account.
   */
  async purchasePhoneNumberByOrgId(orgId: string, phoneNumber: string): Promise<{ success: boolean; sid: string }> {
    await this.prepareOrgAccount(orgId);
    const client = this.getClientByOrgId(orgId);
    if (!client) throw new Error('Twilio client not available for this organization');

    const purchased = await client.incomingPhoneNumbers.create({
      phoneNumber,
      voiceUrl: `${baseUrl()}/voice/inbound`,
      voiceMethod: 'POST',
      smsUrl: `${baseUrl()}/sms/inbound`,
      smsMethod: 'POST',
      statusCallback: `${baseUrl()}/voice/status`,
      statusCallbackMethod: 'POST',
    });
    console.log(`[Twilio] Purchased ${phoneNumber} on org ${orgId} account`);
    rememberNumber(phoneNumber, orgId);

    const sub = getOrgSubaccount(orgId);
    if (sub?.messagingServiceSid) {
      // The org's own texting service (texting works once its registration is approved)
      try {
        await client.messaging.v1.services(sub.messagingServiceSid).phoneNumbers.create({ phoneNumberSid: purchased.sid });
      } catch (err: any) {
        if (err?.code !== 21710) console.error(`[Twilio] Could not add ${phoneNumber} to org messaging service:`, err?.message);
      }
    } else if (!ORG_TWILIO_ENV_PREFIX[orgId]) {
      await this.addToMessagingService(purchased.sid, phoneNumber);
    }

    return { success: true, sid: purchased.sid };
  }

  /** New orgs (no numbers yet) get their own subaccount before buying a number. */
  async prepareOrgAccount(orgId: string): Promise<void> {
    if (ORG_TWILIO_ENV_PREFIX[orgId] || getOrgSubaccount(orgId)) return;
    if (await orgUsesSubaccount(orgId)) {
      const sub = await ensureOrgSubaccount(orgId);
      if (!sub) throw new Error('Could not set up a phone account for this organization. Please try again.');
    }
  }

  /**
   * Cancel a number in Twilio, but only when it lives in the org's own
   * subaccount (shared parent-account numbers are never released here).
   */
  async releasePhoneNumberByOrgId(orgId: string, phoneNumber: string): Promise<boolean> {
    const sub = getOrgSubaccount(orgId);
    if (!sub) return false;
    const client = subaccountClient(sub.accountSid);
    const [num] = await client.incomingPhoneNumbers.list({ phoneNumber, limit: 1 });
    if (!num) return false;
    await client.incomingPhoneNumbers(num.sid).remove();
    forgetNumber(phoneNumber);
    console.log(`[Twilio] Released ${phoneNumber} from org ${orgId} subaccount`);
    return true;
  }

  /**
   * Get the appropriate Twilio client for an organization.
   * If org has a subaccount configured, returns a client with those credentials.
   * Otherwise, falls back to the master account client.
   * 
   * @param orgConfig - The organization's Twilio config (from DB)
   * @returns Twilio client for the org, or master client as fallback
   */
  getClientForOrg(orgConfig: { subaccountSid?: string | null; subaccountAuthToken?: string | null; usesMasterAccount?: boolean } | null): twilio.Twilio | null {
    // If no config or explicitly using master account, return master client
    if (!orgConfig || orgConfig.usesMasterAccount !== false) {
      return this.client;
    }

    // If org has subaccount credentials, create a client with those
    if (orgConfig.subaccountSid && orgConfig.subaccountAuthToken) {
      return this.createClientWithCredentials(orgConfig.subaccountSid, orgConfig.subaccountAuthToken);
    }

    // Fallback to master account
    return this.client;
  }

  /**
   * Get phone numbers for a specific organization.
   * Uses org's subaccount if configured, otherwise master account.
   */
  async getIncomingPhoneNumbersForOrg(orgConfig: { subaccountSid?: string | null; subaccountAuthToken?: string | null; usesMasterAccount?: boolean } | null): Promise<TwilioPhoneNumber[]> {
    const client = this.getClientForOrg(orgConfig);
    
    if (!client) {
      throw new Error('Twilio client not available for this organization');
    }

    try {
      const accountSid = orgConfig?.subaccountSid || process.env.TWILIO_ACCOUNT_SID!;
      console.log('Fetching phone numbers for account:', accountSid);
      
      const numbers = await client.incomingPhoneNumbers.list({ limit: 100 });
      console.log(`Found ${numbers.length} phone numbers`);
      
      return numbers.map(number => ({
        phoneNumber: number.phoneNumber,
        friendlyName: number.friendlyName,
        capabilities: {
          voice: number.capabilities.voice ?? false,
          SMS: number.capabilities.sms ?? false,
          MMS: number.capabilities.mms ?? false,
        },
      }));
    } catch (error) {
      console.error('Error fetching phone numbers for org:', error);
      if (error instanceof Error) {
        throw new Error(`Twilio API error: ${error.message}`);
      }
      throw new Error('Failed to fetch phone numbers');
    }
  }

  async getIncomingPhoneNumbers(): Promise<TwilioPhoneNumber[]> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      // First, test the credentials by fetching account info
      console.log('Testing Twilio credentials...');
      const account = await this.client.api.accounts(process.env.TWILIO_ACCOUNT_SID!).fetch();
      console.log('Account fetch successful:', account.friendlyName);
      
      // Now fetch phone numbers
      console.log('Fetching phone numbers...');
      const numbers = await this.client.incomingPhoneNumbers.list({ limit: 100 });
      console.log(`Found ${numbers.length} phone numbers`);
      
      return numbers.map(number => ({
        phoneNumber: number.phoneNumber,
        friendlyName: number.friendlyName,
        capabilities: {
          voice: number.capabilities.voice ?? false,
          SMS: number.capabilities.sms ?? false,
          MMS: number.capabilities.mms ?? false,
        },
      }));
    } catch (error) {
      console.error('Error fetching Twilio phone numbers:', error);
      if (error instanceof Error) {
        throw new Error(`Twilio API error: ${error.message}`);
      }
      throw new Error('Failed to fetch phone numbers from Twilio');
    }
  }

  async searchAvailableNumbers(areaCode?: string, country: string = 'US'): Promise<TwilioPhoneNumber[]> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const searchParams: any = {
        limit: 20,
      };

      if (areaCode) {
        searchParams.areaCode = areaCode;
      }

      const numbers = await this.client.availablePhoneNumbers(country)
        .local
        .list(searchParams);
      
      return numbers.map(number => ({
        phoneNumber: number.phoneNumber,
        friendlyName: number.friendlyName || number.phoneNumber,
        capabilities: {
          voice: number.capabilities.voice ?? false,
          SMS: number.capabilities.sms ?? false,
          MMS: number.capabilities.mms ?? false,
        },
      }));
    } catch (error) {
      console.error('Error searching available phone numbers:', error);
      throw new Error('Failed to search available phone numbers');
    }
  }

  async purchasePhoneNumber(phoneNumber: string): Promise<{ success: boolean; sid: string }> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const baseUrl = process.env.BASE_URL || 'http://localhost:5000';
      
      // Purchase number with webhooks pre-configured
      const purchasedNumber = await this.client.incomingPhoneNumbers.create({
        phoneNumber: phoneNumber,
        voiceUrl: `${baseUrl}/voice/inbound`,
        voiceMethod: 'POST',
        smsUrl: `${baseUrl}/sms/inbound`,
        smsMethod: 'POST',
        statusCallback: `${baseUrl}/voice/status`,
        statusCallbackMethod: 'POST',
      });
      
      console.log(`[Twilio] Purchased ${phoneNumber} with webhooks configured to ${baseUrl}`);
      
      // Add number to A2P Messaging Service for 10DLC compliance
      await this.addToMessagingService(purchasedNumber.sid, phoneNumber);
      
      return {
        success: true,
        sid: purchasedNumber.sid,
      };
    } catch (error) {
      console.error('Error purchasing phone number:', error);
      throw new Error('Failed to purchase phone number');
    }
  }

  /**
   * Add a phone number to the A2P Messaging Service for 10DLC compliance
   * This is required for sending SMS to US numbers
   */
  async addToMessagingService(phoneNumberSid: string, phoneNumber: string): Promise<boolean> {
    if (!this.client) {
      console.warn('[Twilio] Client not initialized, cannot add to Messaging Service');
      return false;
    }

    const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
    if (!messagingServiceSid) {
      console.warn('[Twilio] TWILIO_MESSAGING_SERVICE_SID not configured, SMS may fail with 30034 error');
      return false;
    }

    try {
      await this.client.messaging.v1.services(messagingServiceSid)
        .phoneNumbers
        .create({ phoneNumberSid });
      
      console.log(`[Twilio] Added ${phoneNumber} to Messaging Service ${messagingServiceSid}`);
      return true;
    } catch (error: any) {
      // If already in the service, that's fine
      if (error.code === 21710) {
        console.log(`[Twilio] ${phoneNumber} already in Messaging Service`);
        return true;
      }
      console.error(`[Twilio] Error adding ${phoneNumber} to Messaging Service:`, error.message);
      return false;
    }
  }

  /**
   * Sync all phone numbers from Twilio to the Messaging Service
   * Useful for ensuring all numbers are registered for A2P 10DLC
   */
  async syncAllToMessagingService(): Promise<{ synced: number; failed: number; alreadyInService: number }> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    const messagingServiceSid = process.env.TWILIO_MESSAGING_SERVICE_SID;
    if (!messagingServiceSid) {
      throw new Error('TWILIO_MESSAGING_SERVICE_SID not configured');
    }

    // Get all numbers currently in the messaging service
    const existingNumbers = await this.client.messaging.v1.services(messagingServiceSid)
      .phoneNumbers.list();
    const existingPhoneNumbers = new Set(existingNumbers.map(n => n.phoneNumber));

    // Get all phone numbers in the account
    const allNumbers = await this.client.incomingPhoneNumbers.list();

    let synced = 0;
    let failed = 0;
    let alreadyInService = 0;

    for (const num of allNumbers) {
      if (existingPhoneNumbers.has(num.phoneNumber)) {
        alreadyInService++;
        continue;
      }

      const success = await this.addToMessagingService(num.sid, num.phoneNumber);
      if (success) {
        synced++;
      } else {
        failed++;
      }
    }

    console.log(`[Twilio] Messaging Service sync complete: ${synced} synced, ${alreadyInService} already in service, ${failed} failed`);
    return { synced, failed, alreadyInService };
  }

  async makeCall(params: {
    to: string;
    from: string;
    url?: string;
    statusCallback?: string;
    record?: boolean;
  }): Promise<{ callSid: string; status: string }> {
    const client = this.getClientForNumber(params.from);
    if (!client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const call = await client.calls.create({
        to: params.to,
        from: params.from,
        url: params.url || `${process.env.BASE_URL || 'https://your-repl-url.repl.co'}/voice/outbound-twiml`,
        statusCallback: params.statusCallback || `${process.env.BASE_URL || 'https://your-repl-url.repl.co'}/voice/status`,
        record: params.record || false,
      });

      return {
        callSid: call.sid,
        status: call.status,
      };
    } catch (error) {
      console.error('Error making call:', error);
      if (error instanceof Error) {
        throw new Error(`Twilio call error: ${error.message}`);
      }
      throw new Error('Failed to make call');
    }
  }

  async sendSms(params: {
    to: string;
    from: string;
    body: string;
    statusCallback?: string;
    mediaUrl?: string[];
  }): Promise<{ messageSid: string; status: string }> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const messageParams: any = {
        to: params.to,
        from: params.from,
        body: params.body,
        statusCallback: params.statusCallback || `${process.env.BASE_URL || 'https://your-repl-url.repl.co'}/sms/status`,
      };

      if (params.mediaUrl && params.mediaUrl.length > 0) {
        messageParams.mediaUrl = params.mediaUrl;
      }

      const client = this.getClientForNumber(params.from) || this.client;
      const message = await client.messages.create(messageParams);

      return {
        messageSid: message.sid,
        status: message.status,
      };
    } catch (error) {
      console.error('Error sending SMS:', error);
      if (error instanceof Error) {
        throw new Error(`Twilio SMS error: ${error.message}`);
      }
      throw new Error('Failed to send SMS');
    }
  }

  async getCallStatus(callSid: string, hint?: { orgId?: string | null; accountSid?: string | null }): Promise<any> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const call = await (this.clientFor(hint) || this.client).calls(callSid).fetch();
      return {
        callSid: call.sid,
        status: call.status,
        duration: call.duration,
        direction: call.direction,
        from: call.from,
        to: call.to,
      };
    } catch (error) {
      console.error('Error fetching call status:', error);
      throw new Error('Failed to fetch call status');
    }
  }

  async updateCall(callSid: string, updates: { status?: 'canceled' | 'completed' }, hint?: { orgId?: string | null; accountSid?: string | null }): Promise<void> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      await (this.clientFor(hint) || this.client).calls(callSid).update(updates);
    } catch (error) {
      console.error('Error updating call:', error);
      throw new Error('Failed to update call');
    }
  }

  async getCallDetails(callSid: string, hint?: { orgId?: string | null; accountSid?: string | null }): Promise<{ from: string; to: string }> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const call = await (this.clientFor(hint) || this.client).calls(callSid).fetch();
      return {
        from: call.from,
        to: call.to,
      };
    } catch (error) {
      console.error('Error fetching call details:', error);
      throw new Error('Failed to fetch call details from Twilio');
    }
  }

  async createStudioFlow(friendlyName: string, definition: any): Promise<string> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      console.log('Creating Studio Flow:', friendlyName);
      console.log('Studio Flow definition:', JSON.stringify(definition, null, 2));
      const flow = await this.client.studio.v2.flows.create({
        friendlyName,
        status: 'published',
        definition: definition
      });
      console.log('Studio Flow created with SID:', flow.sid);
      return flow.sid;
    } catch (error: any) {
      console.error('Error creating Studio Flow:', error);
      if (error.details) {
        console.error('Twilio validation errors:', JSON.stringify(error.details, null, 2));
      }
      if (error instanceof Error) {
        throw new Error(`Failed to create Studio Flow: ${error.message}`);
      }
      throw new Error('Failed to create Studio Flow');
    }
  }

  async updateStudioFlow(flowSid: string, friendlyName: string, definition: any): Promise<void> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      console.log('Updating Studio Flow:', flowSid);
      console.log('Studio Flow definition:', JSON.stringify(definition, null, 2));
      await this.client.studio.v2.flows(flowSid).update({
        status: 'published',
        definition: definition
      });
      console.log('Studio Flow updated successfully');
    } catch (error: any) {
      console.error('Error updating Studio Flow:', error);
      if (error.details) {
        console.error('Twilio validation errors:', JSON.stringify(error.details, null, 2));
      }
      if (error instanceof Error) {
        throw new Error(`Failed to update Studio Flow: ${error.message}`);
      }
      throw new Error('Failed to update Studio Flow');
    }
  }

  async assignStudioFlowToNumber(phoneNumberSid: string, flowSid: string): Promise<void> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      console.log('Assigning Studio Flow to phone number:', phoneNumberSid);
      const accountSid = process.env.TWILIO_ACCOUNT_SID;
      await this.client.incomingPhoneNumbers(phoneNumberSid).update({
        voiceUrl: `https://webhooks.twilio.com/v1/Accounts/${accountSid}/Flows/${flowSid}`
      });
      console.log('Studio Flow assigned to phone number successfully');
    } catch (error) {
      console.error('Error assigning Studio Flow to phone number:', error);
      if (error instanceof Error) {
        throw new Error(`Failed to assign Studio Flow to phone number: ${error.message}`);
      }
      throw new Error('Failed to assign Studio Flow to phone number');
    }
  }

  async getPhoneNumberSidByNumber(phoneNumber: string): Promise<string | null> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const numbers = await this.client.incomingPhoneNumbers.list({
        phoneNumber: phoneNumber
      });
      
      if (numbers.length > 0) {
        return numbers[0].sid;
      }
      return null;
    } catch (error) {
      console.error('Error getting phone number SID:', error);
      return null;
    }
  }

  async getPhoneNumberConfig(phoneNumber: string): Promise<{
    sid: string;
    voiceUrl: string | null;
    voiceMethod: string | null;
    smsUrl: string | null;
    smsMethod: string | null;
  } | null> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const numbers = await this.client.incomingPhoneNumbers.list({
        phoneNumber: phoneNumber
      });
      
      if (numbers.length > 0) {
        const num = numbers[0];
        return {
          sid: num.sid,
          voiceUrl: num.voiceUrl || null,
          voiceMethod: num.voiceMethod || null,
          smsUrl: num.smsUrl || null,
          smsMethod: num.smsMethod || null,
        };
      }
      return null;
    } catch (error) {
      console.error('Error getting phone number config:', error);
      return null;
    }
  }

  async updatePhoneNumberWebhook(phoneNumber: string, baseUrl: string): Promise<boolean> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const numbers = await this.client.incomingPhoneNumbers.list({
        phoneNumber: phoneNumber
      });
      
      if (numbers.length === 0) {
        console.error('Phone number not found:', phoneNumber);
        return false;
      }

      const phoneNumberSid = numbers[0].sid;
      console.log(`Updating webhook for ${phoneNumber} (${phoneNumberSid}) to ${baseUrl}/voice/inbound`);
      
      await this.client.incomingPhoneNumbers(phoneNumberSid).update({
        voiceUrl: `${baseUrl}/voice/inbound`,
        voiceMethod: 'POST',
        smsUrl: `${baseUrl}/api/twilio/sms`,
        smsMethod: 'POST',
      });
      
      console.log('Phone number webhook updated successfully');
      return true;
    } catch (error) {
      console.error('Error updating phone number webhook:', error);
      return false;
    }
  }

  generateVoiceToken(identity: string, phoneNumber: string, portalId?: string, orgId?: string): string {
    // Orgs with their own subaccount get tokens for that subaccount, so their
    // calling window places and receives calls on their own numbers.
    const sub = getOrgSubaccount(orgId || getOrgIdForNumber(phoneNumber));
    const useSub = Boolean(sub?.apiKeySid && sub?.apiKeySecret && sub?.twimlAppSid);
    const accountSid = useSub ? sub!.accountSid : process.env.TWILIO_ACCOUNT_SID;
    const apiKey = useSub ? sub!.apiKeySid! : process.env.TWILIO_API_KEY_SID;
    const apiSecret = useSub ? sub!.apiKeySecret! : process.env.TWILIO_API_KEY_SECRET;
    const twimlAppSid = useSub ? sub!.twimlAppSid! : process.env.TWIML_APP_SID;

    console.log('Generating Voice Token for identity:', identity);

    if (!accountSid || !apiKey || !apiSecret || !twimlAppSid) {
      console.error('Missing credentials:', {
        hasAccountSid: !!accountSid,
        hasApiKey: !!apiKey,
        hasApiSecret: !!apiSecret,
        hasTwimlAppSid: !!twimlAppSid
      });
      throw new Error('Voice SDK credentials not configured');
    }

    const AccessToken = twilio.jwt.AccessToken;
    const VoiceGrant = AccessToken.VoiceGrant;

    const token = new AccessToken(accountSid, apiKey, apiSecret, {
      identity: identity,
      ttl: 14400
    });

    const voiceGrant = new VoiceGrant({
      outgoingApplicationSid: twimlAppSid,
      incomingAllow: true
    });

    token.addGrant(voiceGrant);

    const jwt = token.toJwt();
    console.log('Voice token generated successfully');

    return jwt;
  }

  async getTwimlAppConfig(): Promise<{
    sid: string;
    friendlyName: string;
    voiceUrl: string | null;
    voiceMethod: string | null;
    voiceFallbackUrl: string | null;
  } | null> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    const twimlAppSid = process.env.TWIML_APP_SID;
    if (!twimlAppSid) {
      console.error('TWIML_APP_SID not configured');
      return null;
    }

    try {
      const app = await this.client.applications(twimlAppSid).fetch();
      return {
        sid: app.sid,
        friendlyName: app.friendlyName,
        voiceUrl: app.voiceUrl || null,
        voiceMethod: app.voiceMethod || null,
        voiceFallbackUrl: app.voiceFallbackUrl || null,
      };
    } catch (error) {
      console.error('Error fetching TwiML App config:', error);
      return null;
    }
  }

  async updateTwimlAppUrl(baseUrl: string): Promise<boolean> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    const twimlAppSid = process.env.TWIML_APP_SID;
    if (!twimlAppSid) {
      console.error('TWIML_APP_SID not configured');
      return false;
    }

    try {
      console.log(`Updating TwiML App ${twimlAppSid} voice URL to ${baseUrl}/voice/outbound-twiml`);
      await this.client.applications(twimlAppSid).update({
        voiceUrl: `${baseUrl}/voice/outbound-twiml`,
        voiceMethod: 'POST',
      });
      console.log('TwiML App URL updated successfully');
      return true;
    } catch (error) {
      console.error('Error updating TwiML App URL:', error);
      return false;
    }
  }

  async getAllPhoneNumberConfigs(): Promise<Array<{
    phoneNumber: string;
    sid: string;
    voiceUrl: string | null;
    smsUrl: string | null;
  }>> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    try {
      const numbers = await this.client.incomingPhoneNumbers.list({ limit: 100 });
      return numbers.map(num => ({
        phoneNumber: num.phoneNumber,
        sid: num.sid,
        voiceUrl: num.voiceUrl || null,
        smsUrl: num.smsUrl || null,
      }));
    } catch (error) {
      console.error('Error fetching phone number configs:', error);
      return [];
    }
  }

  async updateAllPhoneNumberWebhooks(
    baseUrl: string, 
    studioFlowMap?: Map<string, string>
  ): Promise<{ updated: number; failed: number; skippedStudio: number }> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    const accountSid = process.env.TWILIO_ACCOUNT_SID;
    const numbers = await this.client.incomingPhoneNumbers.list({ limit: 100 });
    let updated = 0;
    let failed = 0;
    let skippedStudio = 0;

    for (const num of numbers) {
      try {
        const studioFlowSid = studioFlowMap?.get(num.phoneNumber);
        
        if (studioFlowSid) {
          console.log(`Updating ${num.phoneNumber} to use Studio Flow ${studioFlowSid}`);
          await this.client.incomingPhoneNumbers(num.sid).update({
            voiceUrl: `https://webhooks.twilio.com/v1/Accounts/${accountSid}/Flows/${studioFlowSid}`,
            voiceMethod: 'POST',
            smsUrl: `${baseUrl}/api/twilio/sms`,
            smsMethod: 'POST',
          });
          skippedStudio++;
        } else {
          console.log(`Updating webhooks for ${num.phoneNumber} to ${baseUrl}`);
          await this.client.incomingPhoneNumbers(num.sid).update({
            voiceUrl: `${baseUrl}/voice/inbound`,
            voiceMethod: 'POST',
            smsUrl: `${baseUrl}/sms/inbound`,
            smsMethod: 'POST',
            statusCallback: `${baseUrl}/voice/status`,
            statusCallbackMethod: 'POST',
          });
          updated++;
        }
      } catch (error) {
        console.error(`Failed to update ${num.phoneNumber}:`, error);
        failed++;
      }
    }

    return { updated, failed, skippedStudio };
  }

  /**
   * Fetch usage records from Twilio for a given month
   * Returns detailed breakdown by category matching Twilio console
   */
  async getUsageRecords(year: number, month: number): Promise<{
    totalCost: number;
    categories: Array<{
      category: string;
      displayName: string;
      count: number;
      usage: number;
      usageUnit: string;
      cost: number;
    }>;
    period: { startDate: string; endDate: string };
  }> {
    if (!this.client) {
      throw new Error('Twilio client not initialized');
    }

    // Calculate date range for the month
    const startDate = new Date(year, month - 1, 1);
    const endDate = new Date(year, month, 0); // Last day of month
    
    const startDateStr = startDate.toISOString().split('T')[0];
    const endDateStr = endDate.toISOString().split('T')[0];

    try {
      // Fetch all usage records for the month using Date objects
      const records = await this.client.usage.records.list({
        startDate: startDate,
        endDate: endDate,
      });

      // Map category names to user-friendly display names
      const categoryDisplayNames: Record<string, string> = {
        'calls': 'Voice Calls (Total)',
        'calls-inbound': 'Inbound Calls',
        'calls-outbound': 'Outbound Calls',
        'calls-client': 'Client Calls (WebRTC)',
        'calls-sip': 'SIP Calls',
        'sms': 'SMS Messages (Total)',
        'sms-inbound': 'Inbound SMS',
        'sms-outbound': 'Outbound SMS',
        'mms': 'MMS Messages',
        'phonenumbers': 'Phone Numbers',
        'phonenumbers-local': 'Local Phone Numbers',
        'phonenumbers-tollfree': 'Toll-Free Numbers',
        'recordings': 'Voice Recordings',
        'transcriptions': 'Call Transcriptions',
        'speech-recognition': 'Speech Recognition',
        'text-to-speech': 'Text to Speech',
        'trunking-origination': 'SIP Trunking Origination',
        'trunking-termination': 'SIP Trunking Termination',
        'studio': 'Studio Flow Executions',
        'totalprice': 'Total Price',
      };

      // Filter and map records with costs > 0 or meaningful categories
      const categories = records
        .filter(record => {
          const cost = parseFloat(String(record.price ?? '0'));
          const count = parseInt(String(record.count ?? '0'), 10);
          // Include if has cost or has usage
          return cost > 0 || count > 0;
        })
        .map(record => ({
          category: record.category,
          displayName: categoryDisplayNames[record.category] || record.category.replace(/-/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
          count: parseInt(String(record.count ?? '0'), 10),
          usage: parseFloat(String(record.usage ?? '0')),
          usageUnit: record.usageUnit || '',
          cost: parseFloat(String(record.price ?? '0')),
        }))
        .sort((a, b) => b.cost - a.cost); // Sort by cost descending

      // Calculate total (use the totalprice category if available)
      const totalRecord = records.find(r => r.category === 'totalprice');
      const totalCost = totalRecord 
        ? parseFloat(String(totalRecord.price ?? '0'))
        : categories.reduce((sum, cat) => sum + cat.cost, 0);

      return {
        totalCost,
        categories,
        period: { startDate: startDateStr, endDate: endDateStr },
      };
    } catch (error) {
      console.error('Error fetching Twilio usage records:', error);
      throw new Error('Failed to fetch usage records from Twilio');
    }
  }

  async getRecentInboundMessages(phoneNumbers: string[], dateSentAfter?: Date, limit: number = 100): Promise<{
    sid: string;
    from: string;
    to: string;
    body: string;
    dateSent: Date;
    numMedia: string;
    status: string;
  }[]> {
    if (!this.client) {
      throw new Error('Twilio not configured');
    }

    try {
      const messages: any[] = [];
      
      for (const phoneNumber of phoneNumbers) {
        const listParams: any = {
          to: phoneNumber,
          limit: Math.ceil(limit / phoneNumbers.length),
        };
        
        if (dateSentAfter) {
          listParams.dateSentAfter = dateSentAfter;
        }

        const numberMessages = await this.client.messages.list(listParams);
        messages.push(...numberMessages);
      }

      return messages.map(msg => ({
        sid: msg.sid,
        from: msg.from,
        to: msg.to,
        body: msg.body || '',
        dateSent: msg.dateSent,
        numMedia: msg.numMedia || '0',
        status: msg.status,
      }));
    } catch (error) {
      console.error('Error fetching messages from Twilio:', error);
      throw new Error('Failed to fetch messages from Twilio');
    }
  }
}

export const twilioService = new TwilioService();
