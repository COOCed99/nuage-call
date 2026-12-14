import { db } from "./db";
import { eq, desc, and, gte, gt, sql, or, exists, inArray, isNotNull, isNull } from "drizzle-orm";
import { normalizeIvrNodeConfig } from "./ivr-normalizer";
import { normalizePhoneForComparison, toE164 } from "./phone-utils";
import {
  portals,
  users,
  authUsers,
  ivrFlowVersions,
  organizations,
  organizationMemberships,
  userActiveOrg,
  portalUsers,
  numberAssignments,
  routingRules,
  usageLogs,
  callEvents,
  smsEvents,
  voicemails,
  callLogs,
  billingConfig,
  failedEvents,
  conversations,
  messages,
  messageMedia,
  ivrFlows,
  ivrNodes,
  ivrEdges,
  teams,
  teamMemberships,
  type Portal,
  type InsertPortal,
  type User,
  type InsertUser,
  type AuthUser,
  type UpsertAuthUser,
  type Organization,
  type OrganizationMembership,
  type UserActiveOrg,
  type InsertUserActiveOrg,
  type PortalUser,
  type InsertPortalUser,
  type NumberAssignment,
  type InsertNumberAssignment,
  type RoutingRule,
  type InsertRoutingRule,
  type UsageLog,
  type InsertUsageLog,
  type CallEvent,
  type InsertCallEvent,
  type SmsEvent,
  type InsertSmsEvent,
  type Voicemail,
  type InsertVoicemail,
  type CallLog,
  type InsertCallLog,
  type BillingConfig,
  type InsertBillingConfig,
  type FailedEvent,
  type InsertFailedEvent,
  type Conversation,
  type InsertConversation,
  type Message,
  type InsertMessage,
  type MessageMedia,
  type InsertMessageMedia,
  type IvrFlow,
  type InsertIvrFlow,
  type IvrNode,
  type InsertIvrNode,
  type IvrEdge,
  type InsertIvrEdge,
  type IvrFlowVersion,
  type InsertIvrFlowVersion,
  type Team,
  type InsertTeam,
  type TeamMembership,
  type InsertTeamMembership,
  organizationTwilioConfigs,
  type OrganizationTwilioConfig,
  type InsertOrganizationTwilioConfig,
  portalVoicemailSettings,
  type PortalVoicemailSettings,
  type InsertPortalVoicemailSettings,
  voicemailBoxes,
  type VoicemailBox,
  type InsertVoicemailBox,
  smsRelayMappings,
  type SmsRelayMapping,
  type InsertSmsRelayMapping,
} from "@shared/schema";

export interface IStorage {
  // Auth Users (for Replit Auth)
  getAuthUser(id: string): Promise<AuthUser | undefined>;
  upsertAuthUser(user: UpsertAuthUser): Promise<AuthUser>;
  getAllAuthUsersWithMemberships(): Promise<Array<AuthUser & {
    memberships: Array<OrganizationMembership & { organizationName: string }>;
    portalMappings: Array<PortalUser & { portalName: string; userName: string | null }>;
  }>>;
  createAuthUserMembership(authUserId: string, organizationId: string, role: 'platform_admin' | 'admin' | 'salesperson'): Promise<OrganizationMembership>;
  updateAuthUserMembership(id: string, role: 'platform_admin' | 'admin' | 'salesperson'): Promise<OrganizationMembership | undefined>;
  deleteAuthUserMembership(id: string): Promise<void>;
  updateOrganizationMember(membershipId: string, organizationId: string, data: { name?: string; email?: string; role?: 'platform_admin' | 'admin' | 'salesperson' }): Promise<{ success: boolean; message?: string }>;
  
  // Organization Memberships (for RBAC)
  getUserMemberships(authUserId: string): Promise<(OrganizationMembership & { organizationName: string })[]>;
  getUserMembershipByOrg(authUserId: string, organizationId: string): Promise<OrganizationMembership | undefined>;
  getMembershipById(membershipId: string): Promise<OrganizationMembership | undefined>;
  
  // User Active Org (for org switching)
  getUserActiveOrg(authUserId: string): Promise<UserActiveOrg | undefined>;
  setUserActiveOrg(authUserId: string, organizationId: string): Promise<UserActiveOrg>;

  // Organizations (for platform admin)
  getAllOrganizations(): Promise<(Organization & { _count: { memberships: number; portals: number } })[]>;
  getOrganization(id: string): Promise<(Organization & { 
    portals: Portal[];
    memberships: Array<OrganizationMembership & { 
      authUserEmail: string | null;
      authUserName: string | null;
    }>;
  }) | undefined>;
  createOrganization(name: string): Promise<Organization>;
  updateOrganization(id: string, name: string): Promise<Organization | undefined>;
  deleteOrganization(id: string): Promise<void>;

  // Portals
  getPortals(organizationId: string): Promise<Portal[]>;
  getAllPortals(): Promise<Portal[]>;
  getPortal(id: string, organizationId: string): Promise<Portal | undefined>;
  getPortalById(id: string): Promise<Portal | undefined>;
  createPortal(portal: InsertPortal): Promise<Portal>;
  updatePortal(id: string, organizationId: string, portal: Partial<InsertPortal>): Promise<Portal | undefined>;
  deletePortal(id: string, organizationId: string): Promise<void>;

  // Users
  getUsers(organizationId: string): Promise<User[]>;
  getUser(id: string, organizationId: string): Promise<User | undefined>;
  createUser(user: InsertUser): Promise<User>;
  updateUser(id: string, organizationId: string, user: Partial<InsertUser>): Promise<User | undefined>;
  deleteUser(id: string, organizationId: string): Promise<void>;

  // Portal User Mappings
  getPortalUsers(organizationId: string): Promise<PortalUser[]>;
  getPortalUser(id: string, organizationId: string): Promise<PortalUser | undefined>;
  getPortalUsersByUserId(userId: string, organizationId: string): Promise<PortalUser[]>;
  getPortalUserByMembership(membershipId: string): Promise<PortalUser | undefined>;
  hasAnyCrmMapping(authUserId: string, membershipId: string | undefined | null, organizationId: string): Promise<boolean>;
  createPortalUser(mapping: InsertPortalUser): Promise<PortalUser>;
  updatePortalUser(id: string, organizationId: string, mapping: Partial<InsertPortalUser>): Promise<PortalUser | undefined>;
  deletePortalUser(id: string, organizationId: string): Promise<void>;
  deletePortalUsersByMembership(membershipId: string, organizationId: string): Promise<void>;
  deleteOrganizationMembership(membershipId: string, organizationId: string): Promise<void>;
  
  // User Forwarding Settings
  getUserForwardingNumber(authUserId: string, organizationId: string): Promise<string | null>;
  updateUserForwardingNumber(authUserId: string, organizationId: string, forwardingPhoneNumber: string | null): Promise<void>;
  getUserForwardingSettings(authUserId: string, organizationId: string): Promise<{ forwardingPhoneNumber: string | null; forwardingAlertsEnabled: boolean; cellOnlyMode: boolean } | null>;
  updateUserForwardingSettings(authUserId: string, organizationId: string, settings: { forwardingPhoneNumber?: string | null; forwardingAlertsEnabled?: boolean; cellOnlyMode?: boolean }): Promise<void>;
  
  // SMS Forwarding Settings
  getSmsForwardingSettings(membershipId: string): Promise<{ enabled: boolean; number: string | null }>;
  updateSmsForwardingSettings(membershipId: string, enabled: boolean, number: string | null): Promise<void>;
  getMembershipsWithSmsForwarding(organizationId: string): Promise<Array<OrganizationMembership & { authUserEmail: string | null }>>;
  getMembershipByUserAndOrg(authUserId: string, organizationId: string): Promise<OrganizationMembership | undefined>;
  
  // SMS Relay Mappings
  getSmsRelayMapping(userPersonalPhone: string, ourNumber: string): Promise<{
    membershipId: string;
    contactPhone: string;
    ourNumber: string;
    conversationId: string;
    organizationId: string;
  } | undefined>;
  upsertSmsRelayMapping(mapping: {
    membershipId: string;
    userPersonalPhone: string;
    contactPhone: string;
    ourNumber: string;
    conversationId: string;
    organizationId: string;
  }): Promise<void>;

  // Teams
  getTeams(organizationId: string, portalId?: string): Promise<Team[]>;
  getTeam(id: string, organizationId: string): Promise<Team | undefined>;
  createTeam(team: InsertTeam): Promise<Team>;
  updateTeam(id: string, organizationId: string, team: Partial<InsertTeam>): Promise<Team | undefined>;
  deleteTeam(id: string, organizationId: string): Promise<void>;
  
  // Team Memberships
  getTeamMembers(teamId: string, organizationId: string): Promise<Array<TeamMembership & { userName: string; userEmail: string; hubspotOwnerId: string | null }>>;
  addTeamMember(membership: InsertTeamMembership): Promise<TeamMembership>;
  removeTeamMember(id: string, organizationId: string): Promise<void>;
  getUserTeams(membershipId: string): Promise<Team[]>;
  getTeamMemberOwnerIds(teamId: string, portalId: string, organizationId: string): Promise<string[]>;
  userHasAllContactsAccess(portalId: string, membershipId: string, organizationId: string): Promise<boolean>;

  // Number Assignments
  getNumberAssignments(organizationId: string): Promise<NumberAssignment[]>;
  getAllNumberAssignments(): Promise<Pick<NumberAssignment, 'phoneNumber' | 'organizationId'>[]>;
  getNumberAssignment(id: string, organizationId: string): Promise<NumberAssignment | undefined>;
  getNumberAssignmentByPhone(phoneNumber: string): Promise<NumberAssignment | undefined>;
  getNumberAssignmentsByPhone(phoneNumber: string, organizationId?: string): Promise<NumberAssignment[]>;
  getNumberAssignmentsByMembership(membershipId: string): Promise<NumberAssignment[]>;
  createNumberAssignment(assignment: InsertNumberAssignment): Promise<NumberAssignment>;
  updateNumberAssignment(id: string, organizationId: string, assignment: Partial<InsertNumberAssignment>): Promise<NumberAssignment | undefined>;
  deleteNumberAssignment(id: string, organizationId: string): Promise<void>;

  // Routing Rules
  getRoutingRules(organizationId: string, brand?: string): Promise<RoutingRule[]>;
  getRoutingRule(id: string, organizationId: string): Promise<RoutingRule | undefined>;
  getActiveRulesByBrand(brand: string, organizationId: string): Promise<RoutingRule[]>;
  createRoutingRule(rule: InsertRoutingRule): Promise<RoutingRule>;
  updateRoutingRule(id: string, organizationId: string, rule: Partial<InsertRoutingRule>): Promise<RoutingRule | undefined>;
  deleteRoutingRule(id: string, organizationId: string): Promise<void>;

  // Usage Logs
  getUsageLogs(organizationId: string, portalId?: string, startDate?: Date): Promise<UsageLog[]>;
  createUsageLog(log: InsertUsageLog): Promise<UsageLog>;
  getUsageStats(organizationId: string, startDate: Date, endDate: Date): Promise<{
    totalVoiceCost: number;
    totalSmsCost: number;
    totalBillable: number;
  }>;

  // Call Events
  getCallEvents(organizationId: string, limit?: number, phoneNumbers?: string[]): Promise<CallEvent[]>;
  getCallEventByCallSid(callSid: string): Promise<CallEvent | undefined>;
  createCallEvent(event: InsertCallEvent): Promise<CallEvent>;
  updateCallEvent(id: string, organizationId: string, event: Partial<InsertCallEvent>): Promise<CallEvent | undefined>;
  getNumbersByMembershipId(membershipId: string): Promise<string[]>;
  getMissedCallsCount(organizationId: string, phoneNumbers?: string[]): Promise<number>;
  getUnreadSmsCount(organizationId: string, phoneNumbers?: string[]): Promise<number>;

  // SMS Events
  getSmsEvents(organizationId: string, limit?: number, phoneNumbers?: string[]): Promise<SmsEvent[]>;
  createSmsEvent(event: InsertSmsEvent): Promise<SmsEvent>;
  
  // Voicemails
  getVoicemails(organizationId: string, limit?: number): Promise<Voicemail[]>;
  getVoicemailByRecordingSid(recordingSid: string): Promise<Voicemail | undefined>;
  createVoicemail(voicemail: InsertVoicemail): Promise<Voicemail>;
  updateVoicemail(id: string, updates: Partial<InsertVoicemail>): Promise<Voicemail | undefined>;
  
  // Voicemail Settings
  getVoicemailSettings(portalId: string, teamId?: string | null): Promise<PortalVoicemailSettings | undefined>;
  upsertVoicemailSettings(settings: InsertPortalVoicemailSettings): Promise<PortalVoicemailSettings>;
  
  // Voicemail Boxes
  getVoicemailBoxes(organizationId: string, boxType?: string): Promise<VoicemailBox[]>;
  getVoicemailBox(id: string, organizationId: string): Promise<VoicemailBox | undefined>;
  getVoicemailBoxById(id: string): Promise<VoicemailBox | undefined>;
  createVoicemailBox(box: InsertVoicemailBox): Promise<VoicemailBox>;
  updateVoicemailBox(id: string, organizationId: string, updates: Partial<InsertVoicemailBox>): Promise<VoicemailBox | undefined>;
  deleteVoicemailBox(id: string, organizationId: string): Promise<void>;
  getVoicemailsByBox(boxId: string, organizationId: string, includeDeleted?: boolean): Promise<Voicemail[]>;
  getUnassignedVoicemails(organizationId: string, includeDeleted?: boolean): Promise<Voicemail[]>;
  softDeleteVoicemail(id: string, organizationId: string, deletedByMembershipId: string): Promise<Voicemail | undefined>;
  softDeleteVoicemailById(id: string, deletedByMembershipId: string): Promise<Voicemail | undefined>;
  getMyVoicemailBoxes(membershipId: string, organizationId: string): Promise<VoicemailBox[]>;
  
  // Call Logs
  getCallLogs(organizationId: string, limit?: number): Promise<CallLog[]>;
  getCallLogByCallSid(callSid: string): Promise<CallLog | undefined>;
  createCallLog(callLog: InsertCallLog): Promise<CallLog>;
  updateCallLog(callSid: string, updates: Partial<InsertCallLog>): Promise<CallLog | undefined>;
  
  // Contact Activity
  getContactActivity(organizationId: string, phoneNumber: string): Promise<{
    calls: CallEvent[];
    sms: SmsEvent[];
    stats: {
      totalCalls: number;
      totalSms: number;
      lastContactedAt: string | null;
      firstContactedAt: string | null;
    };
  }>;

  // Billing Config (global for now, can be per-org later)
  getBillingConfig(): Promise<BillingConfig>;
  updateBillingConfig(config: Partial<InsertBillingConfig>): Promise<BillingConfig>;

  // Failed Events
  getFailedEvents(organizationId: string, status?: string): Promise<FailedEvent[]>;
  getAllFailedEvents(status?: string): Promise<FailedEvent[]>; // System-level: fetch across all orgs for retry service
  createFailedEvent(event: InsertFailedEvent): Promise<FailedEvent>;
  updateFailedEvent(id: string, organizationId: string, event: Partial<InsertFailedEvent>): Promise<FailedEvent | undefined>;
  deleteFailedEvent(id: string, organizationId: string): Promise<void>;

  // Conversations
  getConversations(organizationId: string, portalId?: string, phoneNumbers?: string[]): Promise<Conversation[]>;
  getConversation(id: string, organizationId: string): Promise<Conversation | undefined>;
  getOrCreateConversation(phoneNumber: string, organizationId: string, ourNumber: string, portalId?: string): Promise<Conversation>;
  updateConversation(id: string, organizationId: string, conversation: Partial<InsertConversation>): Promise<Conversation | undefined>;
  markConversationAsRead(id: string, organizationId: string): Promise<void>;
  deleteConversation(id: string, organizationId: string): Promise<void>;

  // Messages
  getMessages(conversationId: string, organizationId: string, limit?: number): Promise<Message[]>;
  getMessage(id: string, organizationId: string): Promise<Message | undefined>;
  getMessageBySid(messageSid: string): Promise<Message | undefined>;
  createMessage(message: InsertMessage): Promise<Message>;
  updateMessageStatus(messageSid: string, status: string, deliveredAt?: Date): Promise<void>;
  updateSmsEventStatus(messageSid: string, status: string): Promise<void>;

  // Message Media
  createMessageMedia(media: InsertMessageMedia): Promise<MessageMedia>;
  getMessageMedia(messageId: string): Promise<MessageMedia[]>;

  // IVR Flows
  getIvrFlows(organizationId: string, portalId?: string): Promise<IvrFlow[]>;
  getIvrFlow(id: string, organizationId: string): Promise<IvrFlow | undefined>;
  getIvrFlowById(id: string): Promise<IvrFlow | undefined>; // For Twilio callbacks (no org check)
  getIvrFlowByPhoneNumber(phoneNumber: string): Promise<IvrFlow | undefined>;
  getAllIvrFlowsWithStudioSids(): Promise<Array<{ phoneNumber: string; studioFlowSid: string }>>;
  createIvrFlow(flow: InsertIvrFlow): Promise<IvrFlow>;
  updateIvrFlow(id: string, organizationId: string, flow: Partial<InsertIvrFlow>): Promise<IvrFlow | undefined>;
  deleteIvrFlow(id: string, organizationId: string): Promise<void>;
  publishIvrFlow(id: string, organizationId: string): Promise<IvrFlow | undefined>;
  updateIvrFlowStudioSid(id: string, organizationId: string, studioFlowSid: string): Promise<IvrFlow | undefined>;

  // IVR Nodes
  getIvrNodes(flowId: string, organizationId: string): Promise<IvrNode[]>;
  getIvrNodeById(id: string): Promise<IvrNode | undefined>; // For Twilio callbacks (no org check)
  createIvrNode(node: InsertIvrNode): Promise<IvrNode>;
  updateIvrNode(id: string, organizationId: string, node: Partial<InsertIvrNode>): Promise<IvrNode | undefined>;
  deleteIvrNode(id: string, organizationId: string): Promise<void>;

  // IVR Edges
  getIvrEdges(flowId: string, organizationId: string): Promise<IvrEdge[]>;
  createIvrEdge(edge: InsertIvrEdge): Promise<IvrEdge>;
  updateIvrEdge(id: string, organizationId: string, edge: Partial<InsertIvrEdge>): Promise<IvrEdge | undefined>;
  deleteIvrEdge(id: string, organizationId: string): Promise<void>;

  // IVR Flow Versions
  getIvrFlowVersions(flowId: string, organizationId: string): Promise<IvrFlowVersion[]>;
  createIvrFlowVersion(version: InsertIvrFlowVersion): Promise<IvrFlowVersion>;
  revertToIvrFlowVersion(versionId: string, organizationId: string): Promise<IvrFlow | undefined>;

  // Dashboard Stats
  getDashboardStats(organizationId: string): Promise<{
    totalPortals: number;
    connectedPortals: number;
    totalUsers: number;
    totalNumbers: number;
    totalCalls: number;
    inboundCalls: number;
    outboundCalls: number;
    totalSms: number;
    inboundSms: number;
    outboundSms: number;
    totalCallMinutes: number;
    totalApiCost: number;
    recentCallEvents: CallEvent[];
    recentSmsEvents: SmsEvent[];
  }>;

  // Organization Twilio Config
  getOrganizationTwilioConfig(organizationId: string): Promise<OrganizationTwilioConfig | undefined>;
  createOrganizationTwilioConfig(config: InsertOrganizationTwilioConfig): Promise<OrganizationTwilioConfig>;
  updateOrganizationTwilioConfig(organizationId: string, config: Partial<InsertOrganizationTwilioConfig>): Promise<OrganizationTwilioConfig | undefined>;
  deleteOrganizationTwilioConfig(organizationId: string): Promise<void>;
}

export class DatabaseStorage implements IStorage {
  // Auth Users (for Replit Auth)
  async getAuthUser(id: string): Promise<AuthUser | undefined> {
    const [user] = await db.select().from(authUsers).where(eq(authUsers.id, id));
    return user;
  }

  async upsertAuthUser(userData: UpsertAuthUser): Promise<AuthUser> {
    const [user] = await db
      .insert(authUsers)
      .values(userData)
      .onConflictDoUpdate({
        target: authUsers.id,
        set: {
          ...userData,
          updatedAt: new Date(),
        },
      })
      .returning();
    return user;
  }

  async getAllAuthUsersWithMemberships() {
    const usersData = await db.select().from(authUsers).orderBy(authUsers.email);
    
    const results = await Promise.all(
      usersData.map(async (user) => {
        const memberships = await db
          .select({
            id: organizationMemberships.id,
            organizationId: organizationMemberships.organizationId,
            authUserId: organizationMemberships.authUserId,
            role: organizationMemberships.role,
            createdAt: organizationMemberships.createdAt,
            updatedAt: organizationMemberships.updatedAt,
            organizationName: organizations.name,
          })
          .from(organizationMemberships)
          .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
          .where(eq(organizationMemberships.authUserId, user.id));

        // Get portal mappings via membershipId
        const membershipIds = memberships.map(m => m.id);
        const portalMappings = membershipIds.length > 0
          ? await db
              .select({
                id: portalUsers.id,
                organizationId: portalUsers.organizationId,
                portalId: portalUsers.portalId,
                internalUserId: portalUsers.internalUserId,
                membershipId: portalUsers.membershipId,
                hubspotOwnerId: portalUsers.hubspotOwnerId,
                createdAt: portalUsers.createdAt,
                portalName: portals.name,
                userName: users.name,
              })
              .from(portalUsers)
              .innerJoin(portals, eq(portalUsers.portalId, portals.id))
              .leftJoin(users, eq(portalUsers.internalUserId, users.id))
              .where(or(...membershipIds.map(id => eq(portalUsers.membershipId, id))))
          : [];

        return {
          ...user,
          memberships,
          portalMappings,
        };
      })
    );

    return results;
  }

  async createAuthUserMembership(authUserId: string, organizationId: string, role: 'platform_admin' | 'admin' | 'salesperson') {
    const [result] = await db
      .insert(organizationMemberships)
      .values({
        authUserId,
        organizationId,
        role,
      })
      .returning();
    return result;
  }

  async updateAuthUserMembership(id: string, role: 'platform_admin' | 'admin' | 'salesperson') {
    const [result] = await db
      .update(organizationMemberships)
      .set({ role, updatedAt: new Date() })
      .where(eq(organizationMemberships.id, id))
      .returning();
    return result;
  }

  async deleteAuthUserMembership(id: string) {
    await db
      .delete(organizationMemberships)
      .where(eq(organizationMemberships.id, id));
  }

  async updateOrganizationMember(membershipId: string, organizationId: string, data: { name?: string; email?: string; role?: 'platform_admin' | 'admin' | 'salesperson' }): Promise<{ success: boolean; message?: string }> {
    const membership = await db
      .select()
      .from(organizationMemberships)
      .where(and(
        eq(organizationMemberships.id, membershipId),
        eq(organizationMemberships.organizationId, organizationId)
      ))
      .limit(1);

    if (membership.length === 0) {
      return { success: false, message: 'Membership not found' };
    }

    const authUserId = membership[0].authUserId;

    if (data.name || data.email) {
      const nameParts = data.name?.split(' ') || [];
      const firstName = nameParts[0];
      const lastName = nameParts.slice(1).join(' ') || undefined;

      const updateData: Partial<{ firstName: string; lastName: string; email: string; updatedAt: Date }> = {
        updatedAt: new Date(),
      };

      if (firstName) updateData.firstName = firstName;
      if (lastName) updateData.lastName = lastName;
      if (data.email) updateData.email = data.email;

      await db
        .update(authUsers)
        .set(updateData)
        .where(eq(authUsers.id, authUserId));
    }

    if (data.role) {
      await db
        .update(organizationMemberships)
        .set({ role: data.role, updatedAt: new Date() })
        .where(eq(organizationMemberships.id, membershipId));
    }

    return { success: true };
  }

  // Organization Memberships (for RBAC)
  async getUserMemberships(authUserId: string): Promise<(OrganizationMembership & { organizationName: string })[]> {
    // First, check if user is a platform_admin (has any active platform_admin membership)
    const platformAdminCheck = await db
      .select()
      .from(organizationMemberships)
      .where(and(
        eq(organizationMemberships.authUserId, authUserId),
        eq(organizationMemberships.role, 'platform_admin'),
        eq(organizationMemberships.status, 'active')
      ))
      .limit(1);
    
    const isPlatformAdmin = platformAdminCheck.length > 0;
    
    if (isPlatformAdmin) {
      // Platform admins get access to ALL organizations (past and future)
      const allOrgs = await db
        .select()
        .from(organizations)
        .where(eq(organizations.status, 'active'))
        .orderBy(organizations.createdAt);
      
      // Return virtual memberships for all organizations
      return allOrgs.map(org => ({
        id: `platform-admin-${authUserId}-${org.id}`,
        organizationId: org.id,
        authUserId: authUserId,
        role: 'platform_admin' as const,
        status: 'active' as const,
        createdAt: org.createdAt,
        updatedAt: org.updatedAt,
        organizationName: org.name,
      }));
    }
    
    // Regular users get their actual memberships
    const results = await db
      .select({
        id: organizationMemberships.id,
        organizationId: organizationMemberships.organizationId,
        authUserId: organizationMemberships.authUserId,
        role: organizationMemberships.role,
        status: organizationMemberships.status,
        createdAt: organizationMemberships.createdAt,
        updatedAt: organizationMemberships.updatedAt,
        organizationName: organizations.name,
      })
      .from(organizationMemberships)
      .innerJoin(organizations, eq(organizationMemberships.organizationId, organizations.id))
      .where(and(
        eq(organizationMemberships.authUserId, authUserId),
        eq(organizationMemberships.status, 'active'),
        eq(organizations.status, 'active')
      ))
      .orderBy(organizationMemberships.createdAt);
    
    return results;
  }

  async getUserMembershipByOrg(authUserId: string, organizationId: string): Promise<OrganizationMembership | undefined> {
    // First check for explicit membership
    const [membership] = await db
      .select()
      .from(organizationMemberships)
      .where(and(
        eq(organizationMemberships.authUserId, authUserId),
        eq(organizationMemberships.organizationId, organizationId)
      ));
    
    if (membership) {
      return membership;
    }
    
    // Check if user is a platform_admin (should have access to all orgs)
    const platformAdminCheck = await db
      .select()
      .from(organizationMemberships)
      .where(and(
        eq(organizationMemberships.authUserId, authUserId),
        eq(organizationMemberships.role, 'platform_admin'),
        eq(organizationMemberships.status, 'active')
      ))
      .limit(1);
    
    if (platformAdminCheck.length > 0) {
      // Return a virtual membership for platform_admin
      const [org] = await db
        .select()
        .from(organizations)
        .where(eq(organizations.id, organizationId));
      
      if (org) {
        return {
          id: `platform-admin-${authUserId}-${organizationId}`,
          organizationId: organizationId,
          authUserId: authUserId,
          role: 'platform_admin' as const,
          status: 'active' as const,
          createdAt: org.createdAt,
          updatedAt: org.updatedAt,
        };
      }
    }
    
    return undefined;
  }

  async getMembershipById(membershipId: string): Promise<OrganizationMembership | undefined> {
    const [membership] = await db
      .select()
      .from(organizationMemberships)
      .where(eq(organizationMemberships.id, membershipId));
    return membership;
  }

  // User Active Org (for org switching)
  async getUserActiveOrg(authUserId: string): Promise<UserActiveOrg | undefined> {
    const [activeOrg] = await db
      .select()
      .from(userActiveOrg)
      .where(eq(userActiveOrg.authUserId, authUserId));
    return activeOrg;
  }

  async setUserActiveOrg(authUserId: string, organizationId: string): Promise<UserActiveOrg> {
    const [activeOrg] = await db
      .insert(userActiveOrg)
      .values({
        authUserId,
        organizationId,
      })
      .onConflictDoUpdate({
        target: userActiveOrg.authUserId,
        set: {
          organizationId,
          updatedAt: new Date(),
        },
      })
      .returning();
    return activeOrg;
  }

  // Organizations
  async getAllOrganizations(): Promise<(Organization & { _count: { memberships: number; portals: number } })[]> {
    const orgs = await db.select().from(organizations);
    
    // Get counts for each organization
    const orgsWithCounts = await Promise.all(
      orgs.map(async (org) => {
        const membershipCount = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(organizationMemberships)
          .where(eq(organizationMemberships.organizationId, org.id));
        
        const portalCount = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(portals)
          .where(eq(portals.organizationId, org.id));
        
        return {
          ...org,
          _count: {
            memberships: membershipCount[0]?.count || 0,
            portals: portalCount[0]?.count || 0,
          },
        };
      })
    );
    
    return orgsWithCounts;
  }

  async createOrganization(name: string): Promise<Organization> {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const [org] = await db
      .insert(organizations)
      .values({ name, slug })
      .returning();
    return org;
  }

  async getOrganizationMembers(organizationId: string) {
    const members = await db
      .select({
        id: organizationMemberships.id,
        organizationId: organizationMemberships.organizationId,
        authUserId: organizationMemberships.authUserId,
        role: organizationMemberships.role,
        createdAt: organizationMemberships.createdAt,
        updatedAt: organizationMemberships.updatedAt,
        forwardingSmsEnabled: organizationMemberships.forwardingSmsEnabled,
        forwardingSmsNumber: organizationMemberships.forwardingSmsNumber,
        email: authUsers.email,
        name: sql<string | null>`COALESCE(${authUsers.firstName} || ' ' || ${authUsers.lastName}, ${authUsers.firstName}, ${authUsers.lastName}, ${authUsers.email})`,
      })
      .from(organizationMemberships)
      .leftJoin(authUsers, eq(organizationMemberships.authUserId, authUsers.id))
      .where(eq(organizationMemberships.organizationId, organizationId))
      .orderBy(sql`COALESCE(${authUsers.firstName}, ${authUsers.email})`);
    
    // Get portal mappings, forwarding number, and assigned phone numbers for each member
    const membersWithMappings = await Promise.all(
      members.map(async (member) => {
        const mappings = await db
          .select({
            id: portalUsers.id,
            portalId: portalUsers.portalId,
            hubspotOwnerId: portalUsers.hubspotOwnerId,
            hubspotOwnerName: portalUsers.hubspotOwnerName,
            forwardingPhoneNumber: portalUsers.forwardingPhoneNumber,
            portalName: portals.name,
          })
          .from(portalUsers)
          .leftJoin(portals, eq(portalUsers.portalId, portals.id))
          .where(eq(portalUsers.membershipId, member.id));
        
        // Get forwarding number from first portal mapping (same across all portals for a user)
        const forwardingPhoneNumber = mappings.length > 0 ? mappings[0].forwardingPhoneNumber : null;
        
        // Get assigned phone numbers for this member
        const assignedNumbers = await db
          .select({
            phoneNumber: numberAssignments.phoneNumber,
            brand: numberAssignments.brand,
            isTeamNumber: numberAssignments.isTeamNumber,
          })
          .from(numberAssignments)
          .where(eq(numberAssignments.membershipId, member.id));
        
        return {
          ...member,
          forwardingPhoneNumber,
          portalMappings: mappings,
          assignedNumbers,
        };
      })
    );
    
    return membersWithMappings;
  }

  async getOrganization(id: string): Promise<(Organization & { 
    portals: Portal[];
    memberships: Array<OrganizationMembership & { 
      authUserEmail: string | null;
      authUserName: string | null;
    }>;
  }) | undefined> {
    const [org] = await db
      .select()
      .from(organizations)
      .where(eq(organizations.id, id));

    if (!org) return undefined;

    const orgPortals = await db
      .select()
      .from(portals)
      .where(eq(portals.organizationId, id));

    const orgMemberships = await db
      .select({
        id: organizationMemberships.id,
        organizationId: organizationMemberships.organizationId,
        authUserId: organizationMemberships.authUserId,
        role: organizationMemberships.role,
        createdAt: organizationMemberships.createdAt,
        updatedAt: organizationMemberships.updatedAt,
        authUserEmail: authUsers.email,
        authUserName: sql<string | null>`COALESCE(${authUsers.firstName} || ' ' || ${authUsers.lastName}, ${authUsers.firstName}, ${authUsers.lastName})`,
      })
      .from(organizationMemberships)
      .leftJoin(authUsers, eq(organizationMemberships.authUserId, authUsers.id))
      .where(eq(organizationMemberships.organizationId, id));

    return {
      ...org,
      portals: orgPortals,
      memberships: orgMemberships,
    };
  }

  async updateOrganization(id: string, name: string): Promise<Organization | undefined> {
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    const [org] = await db
      .update(organizations)
      .set({ name, slug, updatedAt: new Date() })
      .where(eq(organizations.id, id))
      .returning();
    return org;
  }

  async deleteOrganization(id: string): Promise<void> {
    await db.delete(organizations).where(eq(organizations.id, id));
  }

  // Portals
  async getAllPortals(): Promise<Portal[]> {
    return db.select().from(portals);
  }

  async getPortals(organizationId: string): Promise<any[]> {
    // Use a LEFT JOIN with GROUP BY to get portal user counts
    const query = db
      .select({
        id: portals.id,
        name: portals.name,
        organizationId: portals.organizationId,
        hubspotPortalId: portals.hubspotPortalId,
        clientId: portals.clientId,
        clientSecret: portals.clientSecret,
        accessToken: portals.accessToken,
        refreshToken: portals.refreshToken,
        tokenExpiresAt: portals.tokenExpiresAt,
        lastTokenRefresh: portals.lastTokenRefresh,
        status: portals.status,
        lastError: portals.lastError,
        isPrimary: portals.isPrimary,
        createdAt: portals.createdAt,
        updatedAt: portals.updatedAt,
        userCount: sql<number>`COUNT(DISTINCT ${portalUsers.id})::int`,
      })
      .from(portals)
      .leftJoin(portalUsers, eq(portalUsers.portalId, portals.id))
      .groupBy(portals.id);
    
    // Platform admins can view all organizations
    if (organizationId !== "ALL") {
      return await query.where(eq(portals.organizationId, organizationId)).orderBy(portals.name);
    }
    
    return await query.orderBy(portals.name);
  }

  async getPortal(id: string, organizationId: string): Promise<Portal | undefined> {
    const [portal] = await db.select()
      .from(portals)
      .where(and(
        eq(portals.id, id),
        eq(portals.organizationId, organizationId)
      ));
    return portal;
  }

  // Helper for Twilio webhooks - lookup portal by ID without requiring organizationId
  async getPortalById(id: string): Promise<Portal | undefined> {
    const [portal] = await db.select()
      .from(portals)
      .where(eq(portals.id, id));
    return portal;
  }

  async createPortal(portal: InsertPortal): Promise<Portal> {
    const [newPortal] = await db.insert(portals).values(portal).returning();
    return newPortal;
  }

  async updatePortal(id: string, organizationId: string, portal: Partial<InsertPortal>): Promise<Portal | undefined> {
    const [updated] = await db
      .update(portals)
      .set({ ...portal, updatedAt: new Date() })
      .where(and(
        eq(portals.id, id),
        eq(portals.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deletePortal(id: string, organizationId: string): Promise<void> {
    // Delete related records first to avoid foreign key constraint errors
    await db.delete(usageLogs).where(eq(usageLogs.portalId, id));
    
    // Now delete the portal
    await db.delete(portals).where(and(
      eq(portals.id, id),
      eq(portals.organizationId, organizationId)
    ));
  }

  // Users
  async getUsers(organizationId: string): Promise<User[]> {
    const query = db.select().from(users);
    
    // Platform admins can view all organizations
    if (organizationId !== "ALL") {
      return await query.where(eq(users.organizationId, organizationId)).orderBy(users.name);
    }
    
    return await query.orderBy(users.name);
  }

  async getUser(id: string, organizationId: string): Promise<User | undefined> {
    const [user] = await db.select()
      .from(users)
      .where(and(
        eq(users.id, id),
        eq(users.organizationId, organizationId)
      ));
    return user;
  }

  async createUser(user: InsertUser): Promise<User> {
    const [newUser] = await db.insert(users).values(user).returning();
    return newUser;
  }

  async updateUser(id: string, organizationId: string, user: Partial<InsertUser>): Promise<User | undefined> {
    const [updated] = await db
      .update(users)
      .set(user)
      .where(and(
        eq(users.id, id),
        eq(users.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteUser(id: string, organizationId: string): Promise<void> {
    await db.delete(users).where(and(
      eq(users.id, id),
      eq(users.organizationId, organizationId)
    ));
  }

  // Portal User Mappings
  async getPortalUsers(organizationId: string): Promise<PortalUser[]> {
    const query = db.select().from(portalUsers);
    
    // Platform admins can view all organizations
    if (organizationId !== "ALL") {
      return await query.where(eq(portalUsers.organizationId, organizationId));
    }
    
    return await query;
  }

  async getPortalUser(id: string, organizationId: string): Promise<PortalUser | undefined> {
    const [user] = await db
      .select()
      .from(portalUsers)
      .where(and(
        eq(portalUsers.id, id),
        eq(portalUsers.organizationId, organizationId)
      ))
      .limit(1);
    return user;
  }

  async getPortalUsersByUserId(userId: string, organizationId: string): Promise<PortalUser[]> {
    return await db
      .select()
      .from(portalUsers)
      .where(and(
        eq(portalUsers.internalUserId, userId),
        eq(portalUsers.organizationId, organizationId)
      ));
  }

  async getPortalUserByMembership(membershipId: string): Promise<PortalUser | undefined> {
    const result = await db
      .select()
      .from(portalUsers)
      .where(eq(portalUsers.membershipId, membershipId))
      .limit(1);
    return result[0];
  }

  async hasAnyCrmMapping(authUserId: string, membershipId: string | undefined | null, organizationId: string): Promise<boolean> {
    // Check new system: mapping via membershipId (if provided)
    if (membershipId) {
      const newMapping = await this.getPortalUserByMembership(membershipId);
      if (newMapping) return true;
    }

    // Check legacy system: mapping via internalUserId (users table)
    // First get the auth user's email to find the legacy user record
    const authUser = await this.getAuthUser(authUserId);
    if (!authUser?.email) return false;

    // Find legacy user by matching email and organization
    const legacyUser = await db
      .select()
      .from(users)
      .where(and(
        eq(users.email, authUser.email),
        eq(users.organizationId, organizationId)
      ))
      .limit(1);

    if (legacyUser.length > 0) {
      // Check if this legacy user has any portal mappings
      const legacyMappings = await this.getPortalUsersByUserId(legacyUser[0].id, organizationId);
      if (legacyMappings.length > 0) return true;
    }

    return false;
  }

  async createPortalUser(mapping: InsertPortalUser): Promise<PortalUser> {
    const [newMapping] = await db.insert(portalUsers).values(mapping).returning();
    return newMapping;
  }

  async updatePortalUser(id: string, organizationId: string, mapping: Partial<InsertPortalUser>): Promise<PortalUser | undefined> {
    const [updated] = await db
      .update(portalUsers)
      .set(mapping)
      .where(and(
        eq(portalUsers.id, id),
        eq(portalUsers.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deletePortalUser(id: string, organizationId: string): Promise<void> {
    await db.delete(portalUsers).where(and(
      eq(portalUsers.id, id),
      eq(portalUsers.organizationId, organizationId)
    ));
  }

  async deletePortalUsersByMembership(membershipId: string, organizationId: string): Promise<void> {
    await db.delete(portalUsers).where(and(
      eq(portalUsers.membershipId, membershipId),
      eq(portalUsers.organizationId, organizationId)
    ));
  }

  async deleteOrganizationMembership(membershipId: string, organizationId: string): Promise<void> {
    await db.delete(organizationMemberships).where(and(
      eq(organizationMemberships.id, membershipId),
      eq(organizationMemberships.organizationId, organizationId)
    ));
  }

  // User Forwarding Settings
  async getUserForwardingNumber(authUserId: string, organizationId: string): Promise<string | null> {
    // Get the user's membership in this organization
    const membership = await this.getUserMembershipByOrg(authUserId, organizationId);
    if (!membership) {
      return null;
    }

    // Get any portal user mapping for this membership (forwarding number is same across all portals)
    const portalUser = await this.getPortalUserByMembership(membership.id);
    return portalUser?.forwardingPhoneNumber || null;
  }

  async updateUserForwardingNumber(authUserId: string, organizationId: string, forwardingPhoneNumber: string | null): Promise<void> {
    // Get the user's membership in this organization
    const membership = await this.getUserMembershipByOrg(authUserId, organizationId);
    if (!membership) {
      throw new Error('User membership not found in organization');
    }

    // Update forwarding number for all portal user mappings for this membership
    await db
      .update(portalUsers)
      .set({ forwardingPhoneNumber })
      .where(and(
        eq(portalUsers.membershipId, membership.id),
        eq(portalUsers.organizationId, organizationId)
      ));
  }

  async getUserForwardingSettings(authUserId: string, organizationId: string): Promise<{ forwardingPhoneNumber: string | null; forwardingAlertsEnabled: boolean } | null> {
    // Get the user's membership in this organization
    const membership = await this.getUserMembershipByOrg(authUserId, organizationId);
    if (!membership) {
      return null;
    }

    // Get any portal user mapping for this membership
    const portalUser = await this.getPortalUserByMembership(membership.id);
    if (!portalUser) {
      return null;
    }
    
    return {
      forwardingPhoneNumber: portalUser.forwardingPhoneNumber || null,
      forwardingAlertsEnabled: portalUser.forwardingAlertsEnabled ?? true,
      cellOnlyMode: portalUser.cellOnlyMode ?? false
    };
  }

  async updateUserForwardingSettings(authUserId: string, organizationId: string, settings: { forwardingPhoneNumber?: string | null; forwardingAlertsEnabled?: boolean; cellOnlyMode?: boolean }): Promise<void> {
    // Get the user's membership in this organization
    const membership = await this.getUserMembershipByOrg(authUserId, organizationId);
    if (!membership) {
      throw new Error('User membership not found in organization');
    }

    // Build update object with only defined values
    const updateData: Record<string, any> = {};
    if (settings.forwardingPhoneNumber !== undefined) {
      updateData.forwardingPhoneNumber = settings.forwardingPhoneNumber;
    }
    if (settings.forwardingAlertsEnabled !== undefined) {
      updateData.forwardingAlertsEnabled = settings.forwardingAlertsEnabled;
    }
    if (settings.cellOnlyMode !== undefined) {
      updateData.cellOnlyMode = settings.cellOnlyMode;
    }

    if (Object.keys(updateData).length > 0) {
      await db
        .update(portalUsers)
        .set(updateData)
        .where(and(
          eq(portalUsers.membershipId, membership.id),
          eq(portalUsers.organizationId, organizationId)
        ));
    }
  }

  // SMS Forwarding Settings
  async getSmsForwardingSettings(membershipId: string): Promise<{ enabled: boolean; number: string | null }> {
    const [membership] = await db
      .select({
        enabled: organizationMemberships.forwardingSmsEnabled,
        number: organizationMemberships.forwardingSmsNumber,
      })
      .from(organizationMemberships)
      .where(eq(organizationMemberships.id, membershipId));
    
    return membership ? { enabled: membership.enabled, number: membership.number } : { enabled: false, number: null };
  }

  async updateSmsForwardingSettings(membershipId: string, enabled: boolean, number: string | null): Promise<void> {
    await db
      .update(organizationMemberships)
      .set({ 
        forwardingSmsEnabled: enabled,
        forwardingSmsNumber: number,
        updatedAt: new Date(),
      })
      .where(eq(organizationMemberships.id, membershipId));
  }

  async getMembershipsWithSmsForwarding(organizationId: string): Promise<Array<OrganizationMembership & { authUserEmail: string | null }>> {
    const result = await db
      .select({
        id: organizationMemberships.id,
        organizationId: organizationMemberships.organizationId,
        authUserId: organizationMemberships.authUserId,
        role: organizationMemberships.role,
        status: organizationMemberships.status,
        forwardingSmsEnabled: organizationMemberships.forwardingSmsEnabled,
        forwardingSmsNumber: organizationMemberships.forwardingSmsNumber,
        createdAt: organizationMemberships.createdAt,
        updatedAt: organizationMemberships.updatedAt,
        authUserEmail: authUsers.email,
      })
      .from(organizationMemberships)
      .innerJoin(authUsers, eq(organizationMemberships.authUserId, authUsers.id))
      .where(and(
        eq(organizationMemberships.organizationId, organizationId),
        eq(organizationMemberships.forwardingSmsEnabled, true),
        isNotNull(organizationMemberships.forwardingSmsNumber)
      ));
    
    return result;
  }

  async getMembershipByUserAndOrg(authUserId: string, organizationId: string): Promise<OrganizationMembership | undefined> {
    const [membership] = await db
      .select()
      .from(organizationMemberships)
      .where(and(
        eq(organizationMemberships.authUserId, authUserId),
        eq(organizationMemberships.organizationId, organizationId)
      ))
      .limit(1);
    
    return membership;
  }

  // SMS Relay Mappings
  async getSmsRelayMapping(userPersonalPhone: string, ourNumber: string): Promise<{
    membershipId: string;
    contactPhone: string;
    ourNumber: string;
    conversationId: string;
    organizationId: string;
  } | undefined> {
    // Normalize phones for lookup
    const normalizedUserPhone = toE164(userPersonalPhone);
    const normalizedOurNumber = toE164(ourNumber);
    
    // Look for a mapping where:
    // 1. The user's personal phone matches (where the relay was sent TO)
    // 2. The Nuage Call number matches (where the reply was sent TO)
    const [mapping] = await db
      .select({
        membershipId: smsRelayMappings.membershipId,
        contactPhone: smsRelayMappings.contactPhone,
        ourNumber: smsRelayMappings.ourNumber,
        conversationId: smsRelayMappings.conversationId,
        organizationId: smsRelayMappings.organizationId,
      })
      .from(smsRelayMappings)
      .where(and(
        eq(smsRelayMappings.userPersonalPhone, normalizedUserPhone),
        eq(smsRelayMappings.ourNumber, normalizedOurNumber)
      ))
      .orderBy(desc(smsRelayMappings.lastMessageAt))
      .limit(1);
    
    return mapping;
  }

  async upsertSmsRelayMapping(mapping: {
    membershipId: string;
    userPersonalPhone: string;
    contactPhone: string;
    ourNumber: string;
    conversationId: string;
    organizationId: string;
  }): Promise<void> {
    const normalizedUserPhone = toE164(mapping.userPersonalPhone);
    const normalizedContactPhone = toE164(mapping.contactPhone);
    const normalizedOurNumber = toE164(mapping.ourNumber);
    
    await db
      .insert(smsRelayMappings)
      .values({
        membershipId: mapping.membershipId,
        userPersonalPhone: normalizedUserPhone,
        contactPhone: normalizedContactPhone,
        ourNumber: normalizedOurNumber,
        conversationId: mapping.conversationId,
        organizationId: mapping.organizationId,
        lastMessageAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [smsRelayMappings.membershipId, smsRelayMappings.contactPhone, smsRelayMappings.ourNumber],
        set: {
          conversationId: mapping.conversationId,
          lastMessageAt: new Date(),
        },
      });
  }

  // Teams
  async getTeams(organizationId: string, portalId?: string): Promise<Team[]> {
    const query = db.select().from(teams);
    
    if (portalId) {
      return await query.where(and(
        eq(teams.organizationId, organizationId),
        eq(teams.portalId, portalId)
      ));
    }
    
    return await query.where(eq(teams.organizationId, organizationId));
  }

  async getTeam(id: string, organizationId: string): Promise<Team | undefined> {
    const [team] = await db.select().from(teams).where(and(
      eq(teams.id, id),
      eq(teams.organizationId, organizationId)
    ));
    return team;
  }

  async createTeam(team: InsertTeam): Promise<Team> {
    const [newTeam] = await db.insert(teams).values(team).returning();
    return newTeam;
  }

  async updateTeam(id: string, organizationId: string, team: Partial<InsertTeam>): Promise<Team | undefined> {
    const [updated] = await db
      .update(teams)
      .set(team)
      .where(and(
        eq(teams.id, id),
        eq(teams.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteTeam(id: string, organizationId: string): Promise<void> {
    await db.delete(teams).where(and(
      eq(teams.id, id),
      eq(teams.organizationId, organizationId)
    ));
  }

  // Team Memberships
  async getTeamMembers(teamId: string, organizationId: string): Promise<Array<TeamMembership & { userName: string; userEmail: string; hubspotOwnerId: string | null }>> {
    const result = await db
      .select({
        id: teamMemberships.id,
        teamId: teamMemberships.teamId,
        membershipId: teamMemberships.membershipId,
        createdAt: teamMemberships.createdAt,
        userName: sql<string>`COALESCE(${authUsers.firstName} || ' ' || ${authUsers.lastName}, ${authUsers.firstName}, ${authUsers.lastName}, ${authUsers.email})`,
        userEmail: authUsers.email,
        hubspotOwnerId: portalUsers.hubspotOwnerId,
      })
      .from(teamMemberships)
      .innerJoin(teams, eq(teamMemberships.teamId, teams.id))
      .innerJoin(organizationMemberships, eq(teamMemberships.membershipId, organizationMemberships.id))
      .innerJoin(authUsers, eq(organizationMemberships.authUserId, authUsers.id))
      .leftJoin(portalUsers, eq(portalUsers.membershipId, organizationMemberships.id))
      .where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teams.organizationId, organizationId),
        eq(organizationMemberships.organizationId, organizationId),
        or(
          eq(portalUsers.organizationId, organizationId),
          sql`${portalUsers.organizationId} IS NULL`
        )
      ));
    
    return result;
  }

  async addTeamMember(membership: InsertTeamMembership): Promise<TeamMembership> {
    const [newMembership] = await db.insert(teamMemberships).values(membership).returning();
    return newMembership;
  }

  async removeTeamMember(id: string, organizationId: string): Promise<void> {
    // Verify the membership belongs to a team AND user in this organization
    await db.delete(teamMemberships)
      .where(and(
        eq(teamMemberships.id, id),
        sql`EXISTS (
          SELECT 1 FROM ${teams} 
          WHERE ${teams.id} = ${teamMemberships.teamId} 
          AND ${teams.organizationId} = ${organizationId}
        )`,
        sql`EXISTS (
          SELECT 1 FROM ${organizationMemberships}
          WHERE ${organizationMemberships.id} = ${teamMemberships.membershipId}
          AND ${organizationMemberships.organizationId} = ${organizationId}
        )`
      ));
  }

  async getUserTeams(membershipId: string): Promise<Team[]> {
    const result = await db
      .select({
        id: teams.id,
        organizationId: teams.organizationId,
        portalId: teams.portalId,
        name: teams.name,
        description: teams.description,
        createdAt: teams.createdAt,
      })
      .from(teamMemberships)
      .innerJoin(teams, eq(teamMemberships.teamId, teams.id))
      .where(eq(teamMemberships.membershipId, membershipId));
    
    return result;
  }

  async getTeamMemberOwnerIds(teamId: string, portalId: string, organizationId: string): Promise<string[]> {
    const result = await db
      .select({
        hubspotOwnerId: portalUsers.hubspotOwnerId,
      })
      .from(teamMemberships)
      .innerJoin(teams, eq(teamMemberships.teamId, teams.id))
      .innerJoin(organizationMemberships, eq(teamMemberships.membershipId, organizationMemberships.id))
      .innerJoin(portalUsers, eq(portalUsers.membershipId, organizationMemberships.id))
      .where(and(
        eq(teamMemberships.teamId, teamId),
        eq(teams.organizationId, organizationId),
        eq(teams.portalId, portalId),
        eq(organizationMemberships.organizationId, organizationId),
        eq(portalUsers.organizationId, organizationId),
        eq(portalUsers.portalId, portalId)
      ));
    
    return result
      .map(r => r.hubspotOwnerId)
      .filter((id): id is string => id !== null);
  }

  async userHasAllContactsAccess(portalId: string, membershipId: string, organizationId: string): Promise<boolean> {
    const result = await db
      .select({ id: teams.id })
      .from(teamMemberships)
      .innerJoin(teams, eq(teamMemberships.teamId, teams.id))
      .innerJoin(organizationMemberships, eq(teamMemberships.membershipId, organizationMemberships.id))
      .where(and(
        eq(teamMemberships.membershipId, membershipId),
        eq(teams.portalId, portalId),
        eq(teams.organizationId, organizationId),
        eq(teams.isAllContactsTeam, true),
        eq(organizationMemberships.organizationId, organizationId)
      ))
      .limit(1);
    return result.length > 0;
  }

  // Number Assignments
  async getNumberAssignments(organizationId: string): Promise<any[]> {
    const query = db
      .select({
        id: numberAssignments.id,
        phoneNumber: numberAssignments.phoneNumber,
        membershipId: numberAssignments.membershipId,
        brand: numberAssignments.brand,
        isTeamNumber: numberAssignments.isTeamNumber,
        organizationId: numberAssignments.organizationId,
        createdAt: numberAssignments.createdAt,
        userName: sql<string | null>`COALESCE(${authUsers.firstName} || ' ' || ${authUsers.lastName}, ${authUsers.firstName}, ${authUsers.lastName}, ${authUsers.email})`,
      })
      .from(numberAssignments)
      .leftJoin(organizationMemberships, eq(numberAssignments.membershipId, organizationMemberships.id))
      .leftJoin(authUsers, eq(organizationMemberships.authUserId, authUsers.id));
    
    // Platform admins can view all organizations
    if (organizationId !== "ALL") {
      return await query.where(eq(numberAssignments.organizationId, organizationId)).orderBy(numberAssignments.phoneNumber);
    }
    
    return await query.orderBy(numberAssignments.phoneNumber);
  }

  async getAllNumberAssignments(): Promise<Pick<NumberAssignment, 'phoneNumber' | 'organizationId'>[]> {
    return await db
      .select({
        phoneNumber: numberAssignments.phoneNumber,
        organizationId: numberAssignments.organizationId,
      })
      .from(numberAssignments);
  }

  async getNumberAssignment(id: string, organizationId: string): Promise<NumberAssignment | undefined> {
    const [assignment] = await db.select()
      .from(numberAssignments)
      .where(and(
        eq(numberAssignments.id, id),
        eq(numberAssignments.organizationId, organizationId)
      ));
    return assignment;
  }

  async getNumberAssignmentByPhone(phoneNumber: string): Promise<NumberAssignment | undefined> {
    const [assignment] = await db.select().from(numberAssignments).where(eq(numberAssignments.phoneNumber, phoneNumber));
    return assignment;
  }

  async getNumberAssignmentsByPhone(phoneNumber: string, organizationId?: string): Promise<NumberAssignment[]> {
    // Database constraint (organization_id, phone_number) ensures all assignments for a phone number
    // belong to the same organization, so no runtime validation needed
    
    if (organizationId) {
      // Scope to specific organization if provided
      const assignments = await db.select()
        .from(numberAssignments)
        .where(and(
          eq(numberAssignments.phoneNumber, phoneNumber),
          eq(numberAssignments.organizationId, organizationId)
        ));
      return assignments;
    }
    
    // Fetch all assignments for the phone number (guaranteed to be from same org by DB constraint)
    const assignments = await db.select()
      .from(numberAssignments)
      .where(eq(numberAssignments.phoneNumber, phoneNumber));
    
    return assignments;
  }

  async getNumberAssignmentsByMembership(membershipId: string): Promise<NumberAssignment[]> {
    const assignments = await db.select()
      .from(numberAssignments)
      .where(eq(numberAssignments.membershipId, membershipId));
    return assignments;
  }

  async createNumberAssignment(assignment: InsertNumberAssignment): Promise<NumberAssignment> {
    // Use transaction with SELECT ... FOR UPDATE to prevent race conditions
    return await db.transaction(async (tx) => {
      // Lock any existing rows for this phone number to prevent concurrent conflicts
      const existing = await tx.select()
        .from(numberAssignments)
        .where(eq(numberAssignments.phoneNumber, assignment.phoneNumber))
        .for('update')
        .limit(1);
      
      if (existing.length > 0 && existing[0].organizationId !== assignment.organizationId) {
        throw new Error(`Phone number ${assignment.phoneNumber} is already assigned to a different organization`);
      }
      
      // Insert the new assignment (unique constraint on phone_number+brand prevents duplicates)
      const [newAssignment] = await tx.insert(numberAssignments).values(assignment).returning();
      return newAssignment;
    });
  }

  async updateNumberAssignment(id: string, organizationId: string, assignment: Partial<InsertNumberAssignment>): Promise<NumberAssignment | undefined> {
    return await db.transaction(async (tx) => {
      // If phone number is being updated, validate it doesn't belong to another org
      if (assignment.phoneNumber) {
        // Lock existing rows for this phone number to prevent race conditions
        const existing = await tx.select()
          .from(numberAssignments)
          .where(and(
            eq(numberAssignments.phoneNumber, assignment.phoneNumber),
            sql`${numberAssignments.id} != ${id}` // Exclude current record
          ))
          .for('update')
          .limit(1);
        
        if (existing.length > 0 && existing[0].organizationId !== organizationId) {
          throw new Error(`Phone number ${assignment.phoneNumber} is already assigned to a different organization`);
        }
      }
      
      const [updated] = await tx
        .update(numberAssignments)
        .set(assignment)
        .where(and(
          eq(numberAssignments.id, id),
          eq(numberAssignments.organizationId, organizationId)
        ))
        .returning();
      return updated;
    });
  }

  async deleteNumberAssignment(id: string, organizationId: string): Promise<void> {
    await db.delete(numberAssignments).where(and(
      eq(numberAssignments.id, id),
      eq(numberAssignments.organizationId, organizationId)
    ));
  }

  // Routing Rules
  async getRoutingRules(organizationId: string, brand?: string): Promise<RoutingRule[]> {
    if (brand) {
      return await db
        .select()
        .from(routingRules)
        .where(and(
          eq(routingRules.organizationId, organizationId),
          eq(routingRules.brand, brand)
        ))
        .orderBy(routingRules.priority);
    }
    return await db.select()
      .from(routingRules)
      .where(eq(routingRules.organizationId, organizationId))
      .orderBy(routingRules.priority);
  }

  async getRoutingRule(id: string, organizationId: string): Promise<RoutingRule | undefined> {
    const [rule] = await db.select()
      .from(routingRules)
      .where(and(
        eq(routingRules.id, id),
        eq(routingRules.organizationId, organizationId)
      ));
    return rule;
  }

  async getActiveRulesByBrand(brand: string, organizationId: string): Promise<RoutingRule[]> {
    const now = new Date();
    return await db
      .select()
      .from(routingRules)
      .where(
        and(
          eq(routingRules.organizationId, organizationId),
          eq(routingRules.brand, brand),
          eq(routingRules.enabled, true),
          sql`(${routingRules.effectiveFrom} IS NULL OR ${routingRules.effectiveFrom} <= ${now})`,
          sql`(${routingRules.effectiveTo} IS NULL OR ${routingRules.effectiveTo} >= ${now})`
        )
      )
      .orderBy(routingRules.priority);
  }

  async createRoutingRule(rule: InsertRoutingRule): Promise<RoutingRule> {
    const [newRule] = await db.insert(routingRules).values(rule).returning();
    return newRule;
  }

  async updateRoutingRule(id: string, organizationId: string, rule: Partial<InsertRoutingRule>): Promise<RoutingRule | undefined> {
    const [updated] = await db
      .update(routingRules)
      .set({ ...rule, updatedAt: new Date() })
      .where(and(
        eq(routingRules.id, id),
        eq(routingRules.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteRoutingRule(id: string, organizationId: string): Promise<void> {
    await db.delete(routingRules).where(and(
      eq(routingRules.id, id),
      eq(routingRules.organizationId, organizationId)
    ));
  }

  // Usage Logs
  async getUsageLogs(organizationId: string, portalId?: string, startDate?: Date): Promise<UsageLog[]> {
    let query = db.select().from(usageLogs);
    
    const conditions = [eq(usageLogs.organizationId, organizationId)];
    if (portalId) {
      conditions.push(eq(usageLogs.portalId, portalId));
    }
    if (startDate) {
      conditions.push(gte(usageLogs.timestamp, startDate));
    }
    
    query = query.where(and(...conditions)) as typeof query;
    
    return await query.orderBy(desc(usageLogs.timestamp));
  }

  async createUsageLog(log: InsertUsageLog): Promise<UsageLog> {
    const [newLog] = await db.insert(usageLogs).values(log).returning();
    // Count against the org's plan allowance (self-serve billed orgs only).
    import("./billing-service")
      .then(({ recordUsage }) => recordUsage(newLog))
      .catch((err) => console.error("[Billing] Failed to record usage:", err?.message));
    return newLog;
  }

  async getUsageStats(organizationId: string, startDate: Date, endDate: Date): Promise<{
    totalVoiceCost: number;
    totalSmsCost: number;
    totalBillable: number;
  }> {
    const logs = await db
      .select()
      .from(usageLogs)
      .where(and(
        eq(usageLogs.organizationId, organizationId),
        gte(usageLogs.timestamp, startDate),
        sql`${usageLogs.timestamp} <= ${endDate}`
      ));

    const stats = logs.reduce((acc, log) => {
      const cost = parseFloat(log.billableUsageCost);
      if (log.eventType.includes('VOICE')) {
        acc.totalVoiceCost += cost;
      } else if (log.eventType.includes('SMS')) {
        acc.totalSmsCost += cost;
      }
      acc.totalBillable += cost;
      return acc;
    }, { totalVoiceCost: 0, totalSmsCost: 0, totalBillable: 0 });

    return stats;
  }

  // Call Events
  async getCallEvents(organizationId: string, limit: number = 100, phoneNumbers?: string[]): Promise<CallEvent[]> {
    const conditions = [eq(callEvents.organizationId, organizationId)];
    
    if (phoneNumbers && phoneNumbers.length > 0) {
      conditions.push(
        or(
          inArray(callEvents.fromNumber, phoneNumbers),
          inArray(callEvents.toNumber, phoneNumbers)
        )!
      );
    }
    
    return await db
      .select()
      .from(callEvents)
      .where(and(...conditions))
      .orderBy(desc(callEvents.timestamp))
      .limit(limit);
  }
  
  async getNumbersByMembershipId(membershipId: string): Promise<string[]> {
    const assignments = await db
      .select({ phoneNumber: numberAssignments.phoneNumber })
      .from(numberAssignments)
      .where(eq(numberAssignments.membershipId, membershipId));
    
    return assignments.map(a => a.phoneNumber);
  }

  async getMissedCallsCount(organizationId: string, phoneNumbers?: string[]): Promise<number> {
    const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    
    const conditions = [
      eq(callEvents.organizationId, organizationId),
      eq(callEvents.direction, 'inbound'),
      inArray(callEvents.status, ['no_answer', 'busy', 'missed']),
      gt(callEvents.timestamp, oneDayAgo)
    ];
    
    if (phoneNumbers && phoneNumbers.length > 0) {
      conditions.push(
        or(
          inArray(callEvents.fromNumber, phoneNumbers),
          inArray(callEvents.toNumber, phoneNumbers)
        )!
      );
    }
    
    const result = await db
      .select({ count: sql<number>`COUNT(*)::int` })
      .from(callEvents)
      .where(and(...conditions));
    
    return result[0]?.count || 0;
  }

  async getUnreadSmsCount(organizationId: string, phoneNumbers?: string[]): Promise<number> {
    const conditions = [eq(conversations.organizationId, organizationId)];
    
    if (phoneNumbers && phoneNumbers.length > 0) {
      conditions.push(inArray(conversations.ourNumber, phoneNumbers));
    }
    
    const result = await db
      .select({ count: sql<number>`COALESCE(SUM(unread_count), 0)::int` })
      .from(conversations)
      .where(and(...conditions));
    
    return result[0]?.count || 0;
  }

  async createCallEvent(event: InsertCallEvent): Promise<CallEvent> {
    const [newEvent] = await db.insert(callEvents).values(event).returning();
    return newEvent;
  }

  async getCallEventByCallSid(callSid: string): Promise<CallEvent | undefined> {
    const [event] = await db
      .select()
      .from(callEvents)
      .where(eq(callEvents.callSid, callSid));
    return event;
  }

  async updateCallEvent(id: string, organizationId: string, event: Partial<InsertCallEvent>): Promise<CallEvent | undefined> {
    const [updated] = await db
      .update(callEvents)
      .set(event)
      .where(and(
        eq(callEvents.id, id),
        eq(callEvents.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  // SMS Events
  async getSmsEvents(organizationId: string, limit: number = 100, phoneNumbers?: string[]): Promise<SmsEvent[]> {
    const conditions = [eq(smsEvents.organizationId, organizationId)];
    
    if (phoneNumbers && phoneNumbers.length > 0) {
      conditions.push(
        or(
          inArray(smsEvents.fromNumber, phoneNumbers),
          inArray(smsEvents.toNumber, phoneNumbers)
        )!
      );
    }
    
    return await db
      .select()
      .from(smsEvents)
      .where(and(...conditions))
      .orderBy(desc(smsEvents.timestamp))
      .limit(limit);
  }

  async createSmsEvent(event: InsertSmsEvent): Promise<SmsEvent> {
    const [newEvent] = await db.insert(smsEvents).values(event).returning();
    return newEvent;
  }

  async updateSmsEventStatus(messageSid: string, status: string): Promise<void> {
    await db
      .update(smsEvents)
      .set({ status })
      .where(eq(smsEvents.messageSid, messageSid));
  }

  async getVoicemails(organizationId: string, limit: number = 100): Promise<Voicemail[]> {
    return await db
      .select()
      .from(voicemails)
      .where(eq(voicemails.organizationId, organizationId))
      .orderBy(desc(voicemails.timestamp))
      .limit(limit);
  }

  async getVoicemailByRecordingSid(recordingSid: string): Promise<Voicemail | undefined> {
    const result = await db
      .select()
      .from(voicemails)
      .where(eq(voicemails.recordingSid, recordingSid))
      .limit(1);
    return result[0];
  }

  async createVoicemail(voicemail: InsertVoicemail): Promise<Voicemail> {
    const [newVoicemail] = await db.insert(voicemails).values(voicemail).returning();
    return newVoicemail;
  }

  async updateVoicemail(id: string, updates: Partial<InsertVoicemail>): Promise<Voicemail | undefined> {
    const [updated] = await db
      .update(voicemails)
      .set(updates)
      .where(eq(voicemails.id, id))
      .returning();
    return updated;
  }

  // Voicemail Settings
  async getVoicemailSettings(portalId: string, teamId?: string | null): Promise<PortalVoicemailSettings | undefined> {
    // If teamId is provided, look for team-specific settings first
    if (teamId) {
      const [teamSettings] = await db
        .select()
        .from(portalVoicemailSettings)
        .where(and(
          eq(portalVoicemailSettings.portalId, portalId),
          eq(portalVoicemailSettings.teamId, teamId)
        ));
      if (teamSettings) return teamSettings;
    }
    
    // Fall back to portal-level settings (where teamId is null)
    const [portalSettings] = await db
      .select()
      .from(portalVoicemailSettings)
      .where(and(
        eq(portalVoicemailSettings.portalId, portalId),
        sql`${portalVoicemailSettings.teamId} IS NULL`
      ));
    return portalSettings;
  }

  async upsertVoicemailSettings(settings: InsertPortalVoicemailSettings): Promise<PortalVoicemailSettings> {
    const [result] = await db
      .insert(portalVoicemailSettings)
      .values(settings)
      .onConflictDoUpdate({
        target: [portalVoicemailSettings.portalId, portalVoicemailSettings.teamId],
        set: {
          ...settings,
          updatedAt: new Date(),
        },
      })
      .returning();
    return result;
  }

  async getCallLogs(organizationId: string, limit: number = 100): Promise<CallLog[]> {
    return await db
      .select()
      .from(callLogs)
      .where(eq(callLogs.organizationId, organizationId))
      .orderBy(desc(callLogs.timestamp))
      .limit(limit);
  }

  async getCallLogByCallSid(callSid: string): Promise<CallLog | undefined> {
    const result = await db
      .select()
      .from(callLogs)
      .where(eq(callLogs.callSid, callSid))
      .limit(1);
    return result[0];
  }

  async createCallLog(callLog: InsertCallLog): Promise<CallLog> {
    const [newCallLog] = await db.insert(callLogs).values(callLog).returning();
    return newCallLog;
  }

  async updateCallLog(callSid: string, updates: Partial<InsertCallLog>): Promise<CallLog | undefined> {
    const [updated] = await db
      .update(callLogs)
      .set(updates)
      .where(eq(callLogs.callSid, callSid))
      .returning();
    return updated;
  }

  async getContactActivity(organizationId: string, phoneNumber: string) {
    // Fetch all calls involving this phone number (inbound or outbound)
    const calls = await db
      .select()
      .from(callEvents)
      .where(
        and(
          eq(callEvents.organizationId, organizationId),
          or(
            eq(callEvents.fromNumber, phoneNumber),
            eq(callEvents.toNumber, phoneNumber)
          )
        )
      )
      .orderBy(desc(callEvents.timestamp))
      .limit(50);

    // Fetch all SMS involving this phone number (inbound or outbound)
    const sms = await db
      .select()
      .from(smsEvents)
      .where(
        and(
          eq(smsEvents.organizationId, organizationId),
          or(
            eq(smsEvents.fromNumber, phoneNumber),
            eq(smsEvents.toNumber, phoneNumber)
          )
        )
      )
      .orderBy(desc(smsEvents.timestamp))
      .limit(50);

    // Calculate stats
    const allEvents = [...calls.map(c => c.timestamp), ...sms.map(s => s.timestamp)].sort();
    const lastContactedAt = allEvents.length > 0 ? allEvents[allEvents.length - 1] : null;
    const firstContactedAt = allEvents.length > 0 ? allEvents[0] : null;

    return {
      calls,
      sms,
      stats: {
        totalCalls: calls.length,
        totalSms: sms.length,
        lastContactedAt: lastContactedAt?.toISOString() ?? null,
        firstContactedAt: firstContactedAt?.toISOString() ?? null,
      }
    };
  }

  // Billing Config
  async getBillingConfig(): Promise<BillingConfig> {
    const [config] = await db.select().from(billingConfig).limit(1);
    
    if (!config) {
      // Create default config if it doesn't exist
      const [newConfig] = await db.insert(billingConfig).values({}).returning();
      return newConfig;
    }
    
    return config;
  }

  async updateBillingConfig(config: Partial<InsertBillingConfig>): Promise<BillingConfig> {
    const existing = await this.getBillingConfig();
    
    const [updated] = await db
      .update(billingConfig)
      .set({ ...config, updatedAt: new Date() })
      .where(eq(billingConfig.id, existing.id))
      .returning();
    
    return updated;
  }

  // Failed Events
  async getFailedEvents(organizationId: string, status?: string): Promise<FailedEvent[]> {
    if (status) {
      return await db
        .select()
        .from(failedEvents)
        .where(and(
          eq(failedEvents.organizationId, organizationId),
          eq(failedEvents.status, status)
        ))
        .orderBy(failedEvents.nextRetryAt);
    }
    return await db
      .select()
      .from(failedEvents)
      .where(eq(failedEvents.organizationId, organizationId))
      .orderBy(desc(failedEvents.createdAt));
  }

  async getAllFailedEvents(status?: string): Promise<FailedEvent[]> {
    if (status) {
      return await db
        .select()
        .from(failedEvents)
        .where(eq(failedEvents.status, status))
        .orderBy(failedEvents.nextRetryAt);
    }
    return await db
      .select()
      .from(failedEvents)
      .orderBy(desc(failedEvents.createdAt));
  }

  async createFailedEvent(event: InsertFailedEvent): Promise<FailedEvent> {
    const [newEvent] = await db.insert(failedEvents).values(event).returning();
    return newEvent;
  }

  async updateFailedEvent(id: string, organizationId: string, event: Partial<InsertFailedEvent>): Promise<FailedEvent | undefined> {
    const [updated] = await db
      .update(failedEvents)
      .set({ ...event, updatedAt: new Date() })
      .where(and(
        eq(failedEvents.id, id),
        eq(failedEvents.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteFailedEvent(id: string, organizationId: string): Promise<void> {
    await db.delete(failedEvents).where(and(
      eq(failedEvents.id, id),
      eq(failedEvents.organizationId, organizationId)
    ));
  }

  // Conversations
  async getConversations(organizationId: string, portalId?: string, phoneNumbers?: string[]): Promise<Conversation[]> {
    // If phone numbers are provided, filter conversations by ourNumber column
    // This ensures reps only see conversations for their assigned numbers
    // NOTE: Do NOT filter by portalId - conversations should be visible regardless of which
    // CRM portal they're linked to. This prevents the issue where switching portals
    // hides conversations (e.g., Stacia Nicole visible under Acme but not SO)
    if (phoneNumbers && phoneNumbers.length > 0) {
      const phoneList = phoneNumbers.map(p => `'${p.replace(/'/g, "''")}'`).join(',');
      
      const result = await db.execute(sql`
        SELECT 
          c.id,
          c.portal_id as "portalId",
          c.phone_number as "phoneNumber",
          c.our_number as "ourNumber",
          c.contact_name as "contactName",
          c.hubspot_contact_id as "hubspotContactId",
          c.last_message_at as "lastMessageAt",
          LEFT(c.last_message_preview, 60) as "lastMessagePreview",
          c.unread_count as "unreadCount",
          c.created_at as "createdAt",
          c.updated_at as "updatedAt",
          c.organization_id as "organizationId"
        FROM conversations c
        WHERE c.organization_id = ${organizationId}
        AND c.our_number IN (${sql.raw(phoneList)})
        ORDER BY c.last_message_at DESC
      `);
      
      return result.rows as Conversation[];
    }
    
    // No phone filter - return most recent conversations for the organization
    // Don't filter by portal - show all conversations
    const conditions = [eq(conversations.organizationId, organizationId)];
    
    return await db
      .select()
      .from(conversations)
      .where(and(...conditions))
      .orderBy(desc(conversations.lastMessageAt))
      .limit(200);
  }

  async getConversation(id: string, organizationId: string): Promise<Conversation | undefined> {
    const [conversation] = await db
      .select()
      .from(conversations)
      .where(and(
        eq(conversations.id, id),
        eq(conversations.organizationId, organizationId)
      ));
    return conversation;
  }

  async getOrCreateConversation(phoneNumber: string, organizationId: string, ourNumber: string, portalId?: string): Promise<Conversation> {
    const normalizedContactPhone = normalizePhoneForComparison(phoneNumber);
    const e164ContactPhone = toE164(phoneNumber);
    const normalizedOurNumber = normalizePhoneForComparison(ourNumber);
    const e164OurNumber = toE164(ourNumber);

    // ---------------------------------------------------------------
    // Step 1: Look for an existing conversation in the primary org.
    // Match by (contactPhone + ourNumber). Also accept legacy rows
    // where ourNumber is NULL (they will be patched with the real
    // ourNumber on the way out so future lookups can find them).
    // ---------------------------------------------------------------
    const orgConversations = await db
      .select()
      .from(conversations)
      .where(eq(conversations.organizationId, organizationId));

    const existing = orgConversations.find(conv => {
      const phoneMatches = normalizePhoneForComparison(conv.phoneNumber) === normalizedContactPhone;
      if (!phoneMatches) return false;
      if (conv.ourNumber) {
        return normalizePhoneForComparison(conv.ourNumber) === normalizedOurNumber;
      }
      // Legacy null ourNumber: match by contact phone only — we will patch ourNumber below.
      return true;
    });

    if (existing) {
      // ---------------------------------------------------------------
      // If this is a legacy null-ourNumber row, check whether a non-null
      // conversation for the same (org, phone, ourNumber) already exists.
      // If so, merge the null one INTO the non-null one rather than
      // patching in place (which would violate the unique index).
      // ---------------------------------------------------------------
      if (!existing.ourNumber) {
        const nonNullMatch = orgConversations.find(conv =>
          conv.ourNumber &&
          normalizePhoneForComparison(conv.ourNumber) === normalizedOurNumber &&
          normalizePhoneForComparison(conv.phoneNumber) === normalizedContactPhone
        );
        if (nonNullMatch) {
          console.log(`[getOrCreateConversation] Merging legacy null-ourNumber conv ${existing.id} into ${nonNullMatch.id}`);
          await db.transaction(async (tx) => {
            await tx
              .update(messages)
              .set({ conversationId: nonNullMatch.id, organizationId })
              .where(eq(messages.conversationId, existing.id));
            await tx
              .delete(conversations)
              .where(eq(conversations.id, existing.id));
          });
          return nonNullMatch;
        }
      }

      const updates: Partial<typeof existing> = {};
      if (existing.phoneNumber !== e164ContactPhone) updates.phoneNumber = e164ContactPhone;
      if (!existing.ourNumber) updates.ourNumber = e164OurNumber;
      if (portalId && existing.portalId !== portalId) updates.portalId = portalId;
      if (Object.keys(updates).length > 0) {
        await db
          .update(conversations)
          .set({ ...updates, updatedAt: new Date() })
          .where(eq(conversations.id, existing.id));
        Object.assign(existing, updates);
      }
      return existing;
    }

    // ---------------------------------------------------------------
    // Step 2: Cross-org migration fallback — check if the conversation
    // exists in a different org (legacy routing bug) and migrate it.
    // ---------------------------------------------------------------
    const allAssignmentsForNumber = await db
      .select()
      .from(numberAssignments)
      .where(eq(numberAssignments.phoneNumber, e164OurNumber));

    const alternateOrgIds = Array.from(
      new Set(
        allAssignmentsForNumber
          .map(na => na.organizationId)
          .filter((id): id is string => Boolean(id) && id !== organizationId)
      )
    );

    for (const altOrgId of alternateOrgIds) {
      const altConversations = await db
        .select()
        .from(conversations)
        .where(eq(conversations.organizationId, altOrgId));

      const altExisting = altConversations.find(conv => {
        const phoneMatches = normalizePhoneForComparison(conv.phoneNumber) === normalizedContactPhone;
        if (!phoneMatches) return false;
        if (conv.ourNumber) {
          return normalizePhoneForComparison(conv.ourNumber) === normalizedOurNumber;
        }
        return true; // Legacy null ourNumber
      });

      if (altExisting) {
        console.log(`[getOrCreateConversation] Migrating conversation from alt org ${altOrgId} → ${organizationId}`);
        await db.transaction(async (tx) => {
          await tx
            .update(conversations)
            .set({ organizationId, ourNumber: e164OurNumber, updatedAt: new Date() })
            .where(eq(conversations.id, altExisting.id));
          await tx
            .update(messages)
            .set({ organizationId })
            .where(eq(messages.conversationId, altExisting.id));
        });
        altExisting.organizationId = organizationId;
        altExisting.ourNumber = e164OurNumber;
        return altExisting;
      }
    }

    // ---------------------------------------------------------------
    // Step 3: Atomically insert or find via ON CONFLICT.
    // The unique partial index on (organization_id, phone_number, our_number)
    // WHERE our_number IS NOT NULL ensures that two simultaneous inbound
    // messages from the same contact can never create two rows — the
    // second writer simply gets back the row the first writer created.
    // ---------------------------------------------------------------
    const result = await db.execute(sql`
      INSERT INTO conversations (
        id, organization_id, portal_id, phone_number, our_number,
        last_message_at, unread_count, created_at, updated_at
      )
      VALUES (
        gen_random_uuid(),
        ${organizationId}::uuid,
        ${(portalId ?? null)}::uuid,
        ${e164ContactPhone},
        ${e164OurNumber},
        NOW(), 0, NOW(), NOW()
      )
      ON CONFLICT (organization_id, phone_number, our_number)
      WHERE our_number IS NOT NULL
      DO UPDATE SET updated_at = NOW()
      RETURNING *
    `);

    interface ConversationRawRow {
      id: string;
      organization_id: string;
      portal_id: string | null;
      phone_number: string;
      our_number: string | null;
      contact_name: string | null;
      hubspot_contact_id: string | null;
      last_message_at: Date;
      last_message_preview: string | null;
      unread_count: number;
      created_at: Date;
      updated_at: Date;
    }
    const row = result.rows[0] as unknown as ConversationRawRow;
    return {
      id: row.id,
      organizationId: row.organization_id,
      portalId: row.portal_id ?? null,
      phoneNumber: row.phone_number,
      ourNumber: row.our_number ?? null,
      contactName: row.contact_name ?? null,
      hubspotContactId: row.hubspot_contact_id ?? null,
      lastMessageAt: row.last_message_at,
      lastMessagePreview: row.last_message_preview ?? null,
      unreadCount: row.unread_count,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  async updateConversation(id: string, organizationId: string, conversation: Partial<InsertConversation>): Promise<Conversation | undefined> {
    const [updated] = await db
      .update(conversations)
      .set({ ...conversation, updatedAt: new Date() })
      .where(and(
        eq(conversations.id, id),
        eq(conversations.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async markConversationAsRead(id: string, organizationId: string): Promise<void> {
    await db
      .update(conversations)
      .set({ unreadCount: 0, updatedAt: new Date() })
      .where(and(
        eq(conversations.id, id),
        eq(conversations.organizationId, organizationId)
      ));
  }

  async deleteConversation(id: string, organizationId: string): Promise<void> {
    // Use transaction to ensure atomic deletion of messages and conversation
    await db.transaction(async (tx) => {
      // Delete all messages in the conversation first
      await tx
        .delete(messages)
        .where(and(
          eq(messages.conversationId, id),
          eq(messages.organizationId, organizationId)
        ));
      
      // Delete the conversation
      await tx
        .delete(conversations)
        .where(and(
          eq(conversations.id, id),
          eq(conversations.organizationId, organizationId)
        ));
    });
  }

  // Messages
  async getMessages(conversationId: string, organizationId: string, limit?: number): Promise<Message[]> {
    const query = db
      .select()
      .from(messages)
      .where(and(
        eq(messages.conversationId, conversationId),
        eq(messages.organizationId, organizationId)
      ))
      .orderBy(messages.timestamp); // Oldest first for chat chronological order

    if (limit) {
      return await query.limit(limit);
    }

    return await query;
  }

  async getMessage(id: string, organizationId: string): Promise<Message | undefined> {
    const [message] = await db
      .select()
      .from(messages)
      .where(and(
        eq(messages.id, id),
        eq(messages.organizationId, organizationId)
      ));
    return message;
  }

  async getMessageBySid(messageSid: string): Promise<Message | undefined> {
    const [message] = await db
      .select()
      .from(messages)
      .where(eq(messages.messageSid, messageSid));
    return message;
  }

  async createMessage(message: InsertMessage): Promise<Message> {
    const [newMessage] = await db.insert(messages).values(message).returning();

    await db
      .update(conversations)
      .set({
        lastMessageAt: new Date(),
        lastMessagePreview: message.body || '[Media]',
        updatedAt: new Date(),
      })
      .where(eq(conversations.id, message.conversationId));

    if (message.direction === 'inbound') {
      await db
        .update(conversations)
        .set({
          unreadCount: sql`${conversations.unreadCount} + 1`,
        })
        .where(eq(conversations.id, message.conversationId));
    }

    return newMessage;
  }

  async updateMessageStatus(messageSid: string, status: string, deliveredAt?: Date): Promise<void> {
    const updateData: any = { status };
    if (deliveredAt) {
      updateData.deliveredAt = deliveredAt;
    }

    await db
      .update(messages)
      .set(updateData)
      .where(eq(messages.messageSid, messageSid));
  }

  // Message Media
  async createMessageMedia(media: InsertMessageMedia): Promise<MessageMedia> {
    const [newMedia] = await db.insert(messageMedia).values(media).returning();
    return newMedia;
  }

  async getMessageMedia(messageId: string): Promise<MessageMedia[]> {
    return await db
      .select()
      .from(messageMedia)
      .where(eq(messageMedia.messageId, messageId));
  }

  // IVR Flows
  async getIvrFlows(organizationId: string, portalId?: string): Promise<IvrFlow[]> {
    if (portalId) {
      return await db
        .select()
        .from(ivrFlows)
        .where(and(
          eq(ivrFlows.organizationId, organizationId),
          eq(ivrFlows.portalId, portalId)
        ))
        .orderBy(desc(ivrFlows.updatedAt));
    }
    return await db.select()
      .from(ivrFlows)
      .where(eq(ivrFlows.organizationId, organizationId))
      .orderBy(desc(ivrFlows.updatedAt));
  }

  async getIvrFlow(id: string, organizationId: string): Promise<IvrFlow | undefined> {
    const [flow] = await db.select()
      .from(ivrFlows)
      .where(and(
        eq(ivrFlows.id, id),
        eq(ivrFlows.organizationId, organizationId)
      ));
    return flow;
  }

  async getIvrFlowById(id: string): Promise<IvrFlow | undefined> {
    const [flow] = await db.select()
      .from(ivrFlows)
      .where(eq(ivrFlows.id, id));
    return flow;
  }

  async getIvrFlowByPhoneNumber(phoneNumber: string): Promise<IvrFlow | undefined> {
    const [flow] = await db.select()
      .from(ivrFlows)
      .where(eq(ivrFlows.phoneNumber, phoneNumber));
    return flow;
  }

  async getAllIvrFlowsWithStudioSids(): Promise<Array<{ phoneNumber: string; studioFlowSid: string }>> {
    const flows = await db.select({
      phoneNumber: ivrFlows.phoneNumber,
      studioFlowSid: ivrFlows.studioFlowSid,
    })
      .from(ivrFlows)
      .where(and(
        isNotNull(ivrFlows.phoneNumber),
        isNotNull(ivrFlows.studioFlowSid),
        eq(ivrFlows.status, 'published')
      ));
    return flows.filter(f => f.phoneNumber && f.studioFlowSid) as Array<{ phoneNumber: string; studioFlowSid: string }>;
  }

  async createIvrFlow(flow: InsertIvrFlow): Promise<IvrFlow> {
    const [newFlow] = await db.insert(ivrFlows).values(flow).returning();
    return newFlow;
  }

  async updateIvrFlow(id: string, organizationId: string, flow: Partial<InsertIvrFlow>): Promise<IvrFlow | undefined> {
    const [updated] = await db
      .update(ivrFlows)
      .set({ ...flow, updatedAt: new Date() })
      .where(and(
        eq(ivrFlows.id, id),
        eq(ivrFlows.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteIvrFlow(id: string, organizationId: string): Promise<void> {
    await db.transaction(async (tx) => {
      const verifiedFlow = await tx.select({ id: ivrFlows.id })
        .from(ivrFlows)
        .where(and(
          eq(ivrFlows.id, id),
          eq(ivrFlows.organizationId, organizationId)
        ))
        .limit(1);
      
      if (verifiedFlow.length === 0) {
        throw new Error("Flow not found or access denied");
      }
      
      await tx.delete(ivrEdges)
        .where(eq(ivrEdges.flowId, id));
      
      await tx.delete(ivrNodes)
        .where(eq(ivrNodes.flowId, id));
      
      await tx.delete(ivrFlows)
        .where(eq(ivrFlows.id, id));
    });
  }

  async publishIvrFlow(id: string, organizationId: string): Promise<IvrFlow | undefined> {
    return await db.transaction(async (tx) => {
      const [flow] = await tx
        .select()
        .from(ivrFlows)
        .where(and(
          eq(ivrFlows.id, id),
          eq(ivrFlows.organizationId, organizationId)
        ));
      
      if (!flow) return undefined;

      const newVersionNumber = (flow.publishedVersion || 0) + 1;

      // Get current nodes and edges for version snapshot
      const nodes = await tx
        .select()
        .from(ivrNodes)
        .where(eq(ivrNodes.flowId, id));
      
      const edges = await tx
        .select()
        .from(ivrEdges)
        .where(eq(ivrEdges.flowId, id));

      // Create version snapshot before publishing
      await tx.insert(ivrFlowVersions).values({
        flowId: id,
        organizationId,
        versionNumber: newVersionNumber,
        flowName: flow.name,
        flowDescription: flow.description,
        flowStatus: 'published',
        nodes: nodes as any[],
        edges: edges as any[],
        createdByMembershipId: null, // Could be set from req.user if available
        triggerType: 'publish',
        notes: `Published version ${newVersionNumber}`,
      });

      // Update flow to published status
      const [updated] = await tx
        .update(ivrFlows)
        .set({
          status: 'published',
          publishedAt: new Date(),
          publishedVersion: newVersionNumber,
          updatedAt: new Date(),
        })
        .where(eq(ivrFlows.id, id))
        .returning();
      
      return updated;
    });
  }

  async updateIvrFlowStudioSid(id: string, organizationId: string, studioFlowSid: string): Promise<IvrFlow | undefined> {
    const [updated] = await db
      .update(ivrFlows)
      .set({
        studioFlowSid,
        deployedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(and(
        eq(ivrFlows.id, id),
        eq(ivrFlows.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  // IVR Nodes
  
  async getIvrNodes(flowId: string, organizationId: string): Promise<IvrNode[]> {
    return await db
      .select()
      .from(ivrNodes)
      .where(and(
        eq(ivrNodes.flowId, flowId),
        eq(ivrNodes.organizationId, organizationId)
      ))
      .orderBy(ivrNodes.createdAt);
  }

  async getIvrNodeById(id: string): Promise<IvrNode | undefined> {
    const [node] = await db.select()
      .from(ivrNodes)
      .where(eq(ivrNodes.id, id));
    return node;
  }

  async createIvrNode(node: InsertIvrNode): Promise<IvrNode> {
    // Auto-fix menu node config before persisting using shared normalizer
    const normalizedConfig = normalizeIvrNodeConfig(node.nodeType, node.config || {});
    const [newNode] = await db.insert(ivrNodes).values({ ...node, config: normalizedConfig }).returning();
    return newNode;
  }

  async updateIvrNode(id: string, organizationId: string, node: Partial<InsertIvrNode>): Promise<IvrNode | undefined> {
    let updateData = node;
    
    // Auto-fix menu node config before persisting if config is being updated
    if (node.config) {
      // If nodeType is provided, use it; otherwise fetch from existing node
      let nodeType = node.nodeType;
      if (!nodeType) {
        const existing = await db.query.ivrNodes.findFirst({
          where: and(
            eq(ivrNodes.id, id),
            eq(ivrNodes.organizationId, organizationId)
          ),
        });
        nodeType = existing?.nodeType;
      }
      
      if (nodeType) {
        updateData = { ...node, config: normalizeIvrNodeConfig(nodeType, node.config) };
      }
    }
    
    const [updated] = await db
      .update(ivrNodes)
      .set({ ...updateData, updatedAt: new Date() })
      .where(and(
        eq(ivrNodes.id, id),
        eq(ivrNodes.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteIvrNode(id: string, organizationId: string): Promise<void> {
    await db.delete(ivrNodes).where(and(
      eq(ivrNodes.id, id),
      eq(ivrNodes.organizationId, organizationId)
    ));
  }

  // IVR Edges
  async getIvrEdges(flowId: string, organizationId: string): Promise<IvrEdge[]> {
    return await db
      .select()
      .from(ivrEdges)
      .where(and(
        eq(ivrEdges.flowId, flowId),
        eq(ivrEdges.organizationId, organizationId)
      ))
      .orderBy(ivrEdges.createdAt);
  }

  async createIvrEdge(edge: InsertIvrEdge): Promise<IvrEdge> {
    const [newEdge] = await db.insert(ivrEdges).values(edge).returning();
    return newEdge;
  }

  async updateIvrEdge(id: string, organizationId: string, edge: Partial<InsertIvrEdge>): Promise<IvrEdge | undefined> {
    const [updated] = await db
      .update(ivrEdges)
      .set(edge)
      .where(and(
        eq(ivrEdges.id, id),
        eq(ivrEdges.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteIvrEdge(id: string, organizationId: string): Promise<void> {
    await db.delete(ivrEdges).where(and(
      eq(ivrEdges.id, id),
      eq(ivrEdges.organizationId, organizationId)
    ));
  }

  // IVR Flow Versions
  async getIvrFlowVersions(flowId: string, organizationId: string): Promise<IvrFlowVersion[]> {
    return await db
      .select()
      .from(ivrFlowVersions)
      .where(and(
        eq(ivrFlowVersions.flowId, flowId),
        eq(ivrFlowVersions.organizationId, organizationId)
      ))
      .orderBy(desc(ivrFlowVersions.versionNumber));
  }

  async createIvrFlowVersion(version: InsertIvrFlowVersion): Promise<IvrFlowVersion> {
    const [newVersion] = await db.insert(ivrFlowVersions).values(version).returning();
    return newVersion;
  }

  async revertToIvrFlowVersion(versionId: string, organizationId: string): Promise<IvrFlow | undefined> {
    return await db.transaction(async (tx) => {
      // Get the version to revert to
      const [version] = await tx
        .select()
        .from(ivrFlowVersions)
        .where(and(
          eq(ivrFlowVersions.id, versionId),
          eq(ivrFlowVersions.organizationId, organizationId)
        ));

      if (!version) {
        return undefined;
      }

      const flowId = version.flowId;

      // Verify flow ownership
      const [flow] = await tx
        .select()
        .from(ivrFlows)
        .where(and(
          eq(ivrFlows.id, flowId),
          eq(ivrFlows.organizationId, organizationId)
        ));

      if (!flow) {
        return undefined;
      }

      // Delete all current edges and nodes (cascade delete handles this)
      await tx.delete(ivrEdges).where(eq(ivrEdges.flowId, flowId));
      await tx.delete(ivrNodes).where(eq(ivrNodes.flowId, flowId));

      // Restore nodes from version snapshot
      const nodesToRestore = version.nodes as any[];
      const nodeIdMap = new Map<string, string>(); // old ID -> new ID

      for (const node of nodesToRestore) {
        const oldId = node.id;
        const [restoredNode] = await tx
          .insert(ivrNodes)
          .values({
            organizationId,
            flowId,
            nodeType: node.nodeType,
            label: node.label,
            config: normalizeIvrNodeConfig(node.nodeType, node.config || {}),
            positionX: node.positionX,
            positionY: node.positionY,
          })
          .returning();
        nodeIdMap.set(oldId, restoredNode.id);
      }

      // Restore edges from version snapshot
      const edgesToRestore = version.edges as any[];
      for (const edge of edgesToRestore) {
        const newSourceId = nodeIdMap.get(edge.sourceNodeId);
        const newTargetId = nodeIdMap.get(edge.targetNodeId);
        
        if (newSourceId && newTargetId) {
          await tx.insert(ivrEdges).values({
            organizationId,
            flowId,
            sourceNodeId: newSourceId,
            targetNodeId: newTargetId,
            label: edge.label,
            eventType: edge.eventType,
            condition: edge.condition,
          });
        }
      }

      // Update flow metadata (restore name/description from version)
      const [updatedFlow] = await tx
        .update(ivrFlows)
        .set({
          name: version.flowName,
          description: version.flowDescription,
          status: 'draft', // Reverted flows go back to draft
          updatedAt: new Date(),
        })
        .where(eq(ivrFlows.id, flowId))
        .returning();

      return updatedFlow;
    });
  }

  // Dashboard Stats
  async getDashboardStats(organizationId: string) {
    // Platform admins can view all organizations
    const isViewingAll = organizationId === "ALL";
    
    // Get basic counts
    const portalsQuery = db.select().from(portals);
    const portalsList = isViewingAll 
      ? await portalsQuery 
      : await portalsQuery.where(eq(portals.organizationId, organizationId));
      
    // Count team members from organizationMemberships (active admins and salespeople only, exclude platform_admin)
    const baseCondition = and(
      eq(organizationMemberships.status, 'active'),
      or(
        eq(organizationMemberships.role, 'admin'),
        eq(organizationMemberships.role, 'salesperson')
      )
    );
    const membershipsList = isViewingAll 
      ? await db.select().from(organizationMemberships).where(baseCondition)
      : await db.select().from(organizationMemberships).where(
          and(
            baseCondition,
            eq(organizationMemberships.organizationId, organizationId)
          )
        );
      
    const numbersQuery = db.select().from(numberAssignments);
    const numbersList = isViewingAll 
      ? await numbersQuery 
      : await numbersQuery.where(eq(numberAssignments.organizationId, organizationId));
    
    // Get call events with aggregation
    const callsQuery = db.select().from(callEvents);
    const callsList = isViewingAll 
      ? await callsQuery 
      : await callsQuery.where(eq(callEvents.organizationId, organizationId));
    const inboundCalls = callsList.filter(c => c.direction === 'inbound').length;
    const outboundCalls = callsList.filter(c => c.direction === 'outbound').length;
    const totalCallMinutes = callsList.reduce((sum, c) => sum + (c.durationSeconds || 0), 0) / 60;
    
    // Get SMS events with aggregation
    const smsQuery = db.select().from(smsEvents);
    const smsList = isViewingAll 
      ? await smsQuery 
      : await smsQuery.where(eq(smsEvents.organizationId, organizationId));
    const inboundSms = smsList.filter(s => s.direction === 'inbound').length;
    const outboundSms = smsList.filter(s => s.direction === 'outbound').length;
    
    // Get total API costs from usage logs
    const usageQuery = db.select().from(usageLogs);
    const usageList = isViewingAll 
      ? await usageQuery 
      : await usageQuery.where(eq(usageLogs.organizationId, organizationId));
    const totalApiCost = usageList.reduce((sum, log) => {
      return sum + parseFloat(log.twilioCost?.toString() || '0');
    }, 0);
    
    // Get recent events
    const recentCallEventsQuery = db.select().from(callEvents).orderBy(desc(callEvents.timestamp)).limit(5);
    const recentCallEvents = isViewingAll 
      ? await recentCallEventsQuery 
      : await recentCallEventsQuery.where(eq(callEvents.organizationId, organizationId));
      
    const recentSmsEventsQuery = db.select().from(smsEvents).orderBy(desc(smsEvents.timestamp)).limit(5);
    const recentSmsEvents = isViewingAll 
      ? await recentSmsEventsQuery 
      : await recentSmsEventsQuery.where(eq(smsEvents.organizationId, organizationId));
    
    // Enrich events with contact names from conversations table using batched query
    const enrichEventsWithContacts = async (events: any[]) => {
      if (events.length === 0) return events;
      
      // Collect all unique phone numbers and their normalized versions
      const phoneMap = new Map<string, string>(); // normalized -> original
      events.forEach(event => {
        const externalNumber = event.direction === 'inbound' ? event.fromNumber : event.toNumber;
        const normalizedPhone = toE164(externalNumber);
        phoneMap.set(normalizedPhone, externalNumber);
      });
      
      const normalizedPhones = Array.from(phoneMap.keys());
      
      // Batch query all conversations for these phone numbers
      const convos = normalizedPhones.length > 0 
        ? await db.select({
            phoneNumber: conversations.phoneNumber,
            contactName: conversations.contactName,
            hubspotContactId: conversations.hubspotContactId,
            organizationId: conversations.organizationId,
          }).from(conversations)
            .where(inArray(conversations.phoneNumber, normalizedPhones))
        : [];
      
      // Create lookup map: organizationId+phoneNumber -> contact info
      const contactLookup = new Map<string, { contactName: string | null; hubspotContactId: string | null }>();
      convos.forEach(c => {
        const key = `${c.organizationId}:${c.phoneNumber}`;
        if (!contactLookup.has(key) && c.contactName) {
          contactLookup.set(key, { 
            contactName: c.contactName, 
            hubspotContactId: c.hubspotContactId 
          });
        }
      });
      
      // Enrich events
      return events.map(event => {
        const externalNumber = event.direction === 'inbound' ? event.fromNumber : event.toNumber;
        const normalizedPhone = toE164(externalNumber);
        const key = `${event.organizationId}:${normalizedPhone}`;
        const contact = contactLookup.get(key);
        
        return {
          ...event,
          contactName: contact?.contactName || null,
          hubspotContactId: contact?.hubspotContactId || null,
        };
      });
    };
    
    const enrichedCallEvents = await enrichEventsWithContacts(recentCallEvents);
    const enrichedSmsEvents = await enrichEventsWithContacts(recentSmsEvents);
    
    return {
      totalPortals: portalsList.length,
      connectedPortals: portalsList.filter(p => p.status === 'connected').length,
      totalUsers: membershipsList.length,
      totalNumbers: numbersList.length,
      totalCalls: callsList.length,
      inboundCalls,
      outboundCalls,
      totalSms: smsList.length,
      inboundSms,
      outboundSms,
      totalCallMinutes: Math.round(totalCallMinutes * 100) / 100,
      totalApiCost: Math.round(totalApiCost * 100) / 100,
      recentCallEvents: enrichedCallEvents,
      recentSmsEvents: enrichedSmsEvents,
    };
  }

  // Organization Twilio Config
  async getOrganizationTwilioConfig(organizationId: string): Promise<OrganizationTwilioConfig | undefined> {
    const [config] = await db
      .select()
      .from(organizationTwilioConfigs)
      .where(eq(organizationTwilioConfigs.organizationId, organizationId));
    return config;
  }

  async createOrganizationTwilioConfig(config: InsertOrganizationTwilioConfig): Promise<OrganizationTwilioConfig> {
    const [newConfig] = await db
      .insert(organizationTwilioConfigs)
      .values(config)
      .returning();
    return newConfig;
  }

  async updateOrganizationTwilioConfig(organizationId: string, config: Partial<InsertOrganizationTwilioConfig>): Promise<OrganizationTwilioConfig | undefined> {
    const [updated] = await db
      .update(organizationTwilioConfigs)
      .set({ ...config, updatedAt: new Date() })
      .where(eq(organizationTwilioConfigs.organizationId, organizationId))
      .returning();
    return updated;
  }

  async deleteOrganizationTwilioConfig(organizationId: string): Promise<void> {
    await db
      .delete(organizationTwilioConfigs)
      .where(eq(organizationTwilioConfigs.organizationId, organizationId));
  }

  // Voicemail Boxes
  async getVoicemailBoxes(organizationId: string, boxType?: string): Promise<VoicemailBox[]> {
    const conditions = [eq(voicemailBoxes.organizationId, organizationId)];
    if (boxType) {
      conditions.push(sql`${voicemailBoxes.boxType} = ${boxType}`);
    }
    return await db
      .select()
      .from(voicemailBoxes)
      .where(and(...conditions))
      .orderBy(desc(voicemailBoxes.createdAt));
  }

  async getVoicemailBox(id: string, organizationId: string): Promise<VoicemailBox | undefined> {
    const [box] = await db
      .select()
      .from(voicemailBoxes)
      .where(and(
        eq(voicemailBoxes.id, id),
        eq(voicemailBoxes.organizationId, organizationId)
      ));
    return box;
  }

  async getVoicemailBoxById(id: string): Promise<VoicemailBox | undefined> {
    const [box] = await db
      .select()
      .from(voicemailBoxes)
      .where(eq(voicemailBoxes.id, id));
    return box;
  }

  async createVoicemailBox(box: InsertVoicemailBox): Promise<VoicemailBox> {
    const [newBox] = await db
      .insert(voicemailBoxes)
      .values(box)
      .returning();
    return newBox;
  }

  async updateVoicemailBox(id: string, organizationId: string, updates: Partial<InsertVoicemailBox>): Promise<VoicemailBox | undefined> {
    const [updated] = await db
      .update(voicemailBoxes)
      .set({ ...updates, updatedAt: new Date() })
      .where(and(
        eq(voicemailBoxes.id, id),
        eq(voicemailBoxes.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async deleteVoicemailBox(id: string, organizationId: string): Promise<void> {
    await db
      .delete(voicemailBoxes)
      .where(and(
        eq(voicemailBoxes.id, id),
        eq(voicemailBoxes.organizationId, organizationId)
      ));
  }

  async getVoicemailsByBox(boxId: string, organizationId: string, includeDeleted: boolean = false): Promise<Voicemail[]> {
    // First verify the box belongs to this organization
    const box = await db
      .select()
      .from(voicemailBoxes)
      .where(and(
        eq(voicemailBoxes.id, boxId),
        eq(voicemailBoxes.organizationId, organizationId)
      ))
      .limit(1);
    
    if (box.length === 0) {
      return []; // Box not found or doesn't belong to this org
    }

    const conditions = [
      eq(voicemails.voicemailBoxId, boxId),
      eq(voicemails.organizationId, organizationId)
    ];
    if (!includeDeleted) {
      conditions.push(sql`${voicemails.isDeleted} = false OR ${voicemails.isDeleted} IS NULL`);
    }
    return await db
      .select()
      .from(voicemails)
      .where(and(...conditions))
      .orderBy(desc(voicemails.timestamp));
  }

  async getUnassignedVoicemails(organizationId: string, includeDeleted: boolean = false): Promise<Voicemail[]> {
    const conditions = [
      isNull(voicemails.voicemailBoxId),
      eq(voicemails.organizationId, organizationId)
    ];
    if (!includeDeleted) {
      conditions.push(sql`${voicemails.isDeleted} = false OR ${voicemails.isDeleted} IS NULL`);
    }
    return await db
      .select()
      .from(voicemails)
      .where(and(...conditions))
      .orderBy(desc(voicemails.timestamp));
  }

  async softDeleteVoicemail(id: string, organizationId: string, deletedByMembershipId: string): Promise<Voicemail | undefined> {
    const [updated] = await db
      .update(voicemails)
      .set({
        isDeleted: true,
        deletedAt: new Date(),
        deletedByMembershipId: deletedByMembershipId,
      })
      .where(and(
        eq(voicemails.id, id),
        eq(voicemails.organizationId, organizationId)
      ))
      .returning();
    return updated;
  }

  async softDeleteVoicemailById(id: string, deletedByMembershipId: string): Promise<Voicemail | undefined> {
    const [updated] = await db
      .update(voicemails)
      .set({
        isDeleted: true,
        deletedAt: new Date(),
        deletedByMembershipId: deletedByMembershipId,
      })
      .where(eq(voicemails.id, id))
      .returning();
    return updated;
  }

  async getMyVoicemailBoxes(membershipId: string, organizationId: string): Promise<VoicemailBox[]> {
    // Get boxes that the user can access:
    // 1. Personal boxes owned by this membership
    // 2. Team boxes where the user is a team member
    // 3. All IVR and number boxes in the organization (accessible to all org members)
    
    // Get user's team IDs
    const userTeams = await db
      .select({ teamId: teamMemberships.teamId })
      .from(teamMemberships)
      .where(eq(teamMemberships.membershipId, membershipId));
    const teamIds = userTeams.map(t => t.teamId);

    // Build conditions for accessible boxes
    const accessConditions: any[] = [
      // Personal boxes owned by this user
      and(
        eq(voicemailBoxes.boxType, 'personal'),
        eq(voicemailBoxes.membershipId, membershipId)
      ),
      // IVR boxes (accessible to all)
      eq(voicemailBoxes.boxType, 'ivr'),
      // Number boxes (accessible to all)
      eq(voicemailBoxes.boxType, 'number'),
    ];

    // Team boxes where user is a member
    if (teamIds.length > 0) {
      accessConditions.push(
        and(
          eq(voicemailBoxes.boxType, 'team'),
          inArray(voicemailBoxes.teamId, teamIds)
        )
      );
    }

    return await db
      .select()
      .from(voicemailBoxes)
      .where(and(
        eq(voicemailBoxes.organizationId, organizationId),
        or(...accessConditions)
      ))
      .orderBy(voicemailBoxes.boxType, voicemailBoxes.name);
  }
}

export const storage = new DatabaseStorage();
