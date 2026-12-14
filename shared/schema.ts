import { pgTable, text, uuid, timestamp, integer, decimal, boolean, pgEnum, jsonb, varchar, index, serial, unique, uniqueIndex } from "drizzle-orm/pg-core";
import { relations, sql } from "drizzle-orm";
import { createInsertSchema, createSelectSchema } from "drizzle-zod";
import { z } from "zod";
import crypto from "crypto";

// ===== AUTHENTICATION & MULTI-TENANCY =====

// Session storage table (required for Replit Auth)
export const sessions = pgTable(
  "sessions",
  {
    sid: varchar("sid").primaryKey(),
    sess: jsonb("sess").notNull(),
    expire: timestamp("expire").notNull(),
  },
  (table) => [index("IDX_session_expire").on(table.expire)],
);

// Role hierarchy enum
export const memberRoleEnum = pgEnum('member_role', ['platform_admin', 'admin', 'salesperson']);

// User status enum
export const userStatusEnum = pgEnum('user_status', ['active', 'pending_approval', 'disabled', 'pending_activation']);

// Organization status enum
export const orgStatusEnum = pgEnum('org_status', ['active', 'pending', 'disabled']);

// Organization plan type enum
export const orgPlanTypeEnum = pgEnum('org_plan_type', ['basic', 'premium', 'enterprise']);

// Org invite status enum
export const inviteStatusEnum = pgEnum('invite_status', ['pending', 'approved', 'denied']);

// OAuth provider enum
export const authProviderEnum = pgEnum('auth_provider', ['password', 'google', 'microsoft', 'hubspot']);

// Auth Users table - stores user authentication data
export const authUsers = pgTable("auth_users", {
  id: varchar("id").primaryKey().$defaultFn(() => crypto.randomUUID()), // UUID as string
  email: varchar("email"), // Nullable for migration safety - will be backfilled
  passwordHash: varchar("password_hash"), // Nullable for OAuth-only users
  firstName: varchar("first_name"),
  lastName: varchar("last_name"),
  profileImageUrl: varchar("profile_image_url"),
  emailVerified: boolean("email_verified").notNull().default(false),
  verificationTokenHash: varchar("verification_token_hash"), // Hashed, not plaintext
  verificationTokenExpires: timestamp("verification_token_expires"),
  resetPasswordTokenHash: varchar("reset_password_token_hash"), // Hashed, not plaintext
  resetPasswordExpires: timestamp("reset_password_expires"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  index("auth_users_email_lower_idx").on(sql`lower(${table.email})`),
]);

export type AuthUser = typeof authUsers.$inferSelect;
export type UpsertAuthUser = typeof authUsers.$inferInsert;

// Auth Identities table - maps OAuth providers to users
export const authIdentities = pgTable("auth_identities", {
  id: uuid("id").primaryKey().defaultRandom(),
  authUserId: varchar("auth_user_id").notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  provider: authProviderEnum("provider").notNull(),
  providerUserId: varchar("provider_user_id").notNull(), // External ID from provider
  emailAtAuth: varchar("email_at_auth"), // Email at time of auth (can change on provider side)
  profileImageAtAuth: varchar("profile_image_at_auth"),
  accessToken: varchar("access_token"), // Encrypted in production
  refreshToken: varchar("refresh_token"), // Encrypted in production
  tokenExpiry: timestamp("token_expiry"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  unique().on(table.provider, table.providerUserId), // One external account per provider
  unique().on(table.authUserId, table.provider), // One provider per user (can be relaxed for multi-account)
]);

export const insertAuthIdentitySchema = createInsertSchema(authIdentities).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertAuthIdentity = z.infer<typeof insertAuthIdentitySchema>;
export type AuthIdentity = typeof authIdentities.$inferSelect;

// Organizations table - multi-tenant container
export const organizations = pgTable("organizations", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  slug: text("slug").notNull().unique(),
  status: orgStatusEnum("status").notNull().default('pending'),
  planType: orgPlanTypeEnum("plan_type").notNull().default('basic'),
  allowedUsers: integer("allowed_users").default(10), // NULL = unlimited for enterprise
  logoUrl: text("logo_url"),
  ownerUserId: varchar("owner_user_id").references(() => authUsers.id, { onDelete: 'set null' }),
  billingCycleDay: integer("billing_cycle_day").default(1), // Day of month when billing cycle ends (1-31)
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertOrganizationSchema = createInsertSchema(organizations).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrganization = z.infer<typeof insertOrganizationSchema>;
export type Organization = typeof organizations.$inferSelect;

// Organization Memberships - users belong to orgs with roles
export const organizationMemberships = pgTable("organization_memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  authUserId: varchar("auth_user_id").notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  role: memberRoleEnum("role").notNull().default('salesperson'),
  status: userStatusEnum("status").notNull().default('pending_approval'),
  forwardingSmsEnabled: boolean("forwarding_sms_enabled").notNull().default(false),
  forwardingSmsNumber: text("forwarding_sms_number"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  unique().on(table.organizationId, table.authUserId), // Prevent duplicate memberships
]);

export const insertOrganizationMembershipSchema = createInsertSchema(organizationMemberships).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrganizationMembership = z.infer<typeof insertOrganizationMembershipSchema>;
export type OrganizationMembership = typeof organizationMemberships.$inferSelect;

// User Active Org - tracks currently selected organization per user
// organizationId is TEXT to support "ALL" for platform admins viewing all organizations
export const userActiveOrg = pgTable("user_active_org", {
  authUserId: varchar("auth_user_id").primaryKey().references(() => authUsers.id, { onDelete: 'cascade' }),
  organizationId: text("organization_id").notNull(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export type UserActiveOrg = typeof userActiveOrg.$inferSelect;
export type InsertUserActiveOrg = typeof userActiveOrg.$inferInsert;

// Relations (defined after all tables)
export const authUsersRelations = relations(authUsers, ({ many, one }) => ({
  memberships: many(organizationMemberships),
  identities: many(authIdentities),
  activeOrg: one(userActiveOrg),
}));

export const authIdentitiesRelations = relations(authIdentities, ({ one }) => ({
  user: one(authUsers, {
    fields: [authIdentities.authUserId],
    references: [authUsers.id],
  }),
}));

export const organizationsRelations = relations(organizations, ({ many }) => ({
  memberships: many(organizationMemberships),
  portals: many(portals),
}));

export const organizationMembershipsRelations = relations(organizationMemberships, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [organizationMemberships.organizationId],
    references: [organizations.id],
  }),
  authUser: one(authUsers, {
    fields: [organizationMemberships.authUserId],
    references: [authUsers.id],
  }),
  portalUsers: many(portalUsers),
}));

export const userActiveOrgRelations = relations(userActiveOrg, ({ one }) => ({
  authUser: one(authUsers, {
    fields: [userActiveOrg.authUserId],
    references: [authUsers.id],
  }),
  // No organization relation since organizationId can be "ALL" for platform admins
}));

// Organization Invites - tracks user join requests and approvals
export const orgInvites = pgTable("org_invites", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  authUserId: varchar("auth_user_id").notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  status: inviteStatusEnum("status").notNull().default('pending'),
  decidedBy: varchar("decided_by").references(() => authUsers.id, { onDelete: 'set null' }),
  decisionAt: timestamp("decision_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  // Prevent duplicate pending invites (but allow historical records)
  index("org_invites_unique_pending_idx").on(table.organizationId, table.authUserId, table.status).where(sql`status = 'pending'`),
]);

export const orgInvitesRelations = relations(orgInvites, ({ one }) => ({
  organization: one(organizations, {
    fields: [orgInvites.organizationId],
    references: [organizations.id],
  }),
  user: one(authUsers, {
    fields: [orgInvites.authUserId],
    references: [authUsers.id],
  }),
  decidedByUser: one(authUsers, {
    fields: [orgInvites.decidedBy],
    references: [authUsers.id],
  }),
}));

export const insertOrgInviteSchema = createInsertSchema(orgInvites).omit({
  id: true,
  createdAt: true,
});
export type InsertOrgInvite = z.infer<typeof insertOrgInviteSchema>;
export type OrgInvite = typeof orgInvites.$inferSelect;

// ===== LEGACY SCHEMA (will be migrated) =====

// Enums
export const userRoleEnum = pgEnum('user_role', ['admin', 'agent']);
export const portalStatusEnum = pgEnum('portal_status', ['connected', 'disconnected']);
export const eventTypeEnum = pgEnum('event_type', ['VOICE_IN', 'VOICE_OUT', 'SMS_IN', 'SMS_OUT']);
export const callStatusEnum = pgEnum('call_status', ['ringing', 'in-progress', 'completed', 'missed', 'voicemail', 'busy', 'no_answer']);
export const routingRuleTypeEnum = pgEnum('routing_rule_type', ['business_hours', 'vip_routing', 'fallback', 'load_balance', 'escalation', 'channel_specific']);
export const smsCampaignStatusEnum = pgEnum('sms_campaign_status', ['draft', 'pending', 'in_progress', 'completed', 'cancelled', 'failed']);
export const recipientStatusEnum = pgEnum('recipient_status', ['pending', 'sent', 'failed', 'skipped']);

// Portals Table
export const portals = pgTable("portals", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: 'cascade' }),
  name: text("name").notNull(),
  hubspotPortalId: text("hubspot_portal_id").notNull().unique(),
  // Legacy private-app credentials. NULL = use the app-level HUBSPOT_CLIENT_ID/SECRET
  // (the normal case for marketplace installs).
  clientId: text("client_id"),
  clientSecret: text("client_secret"),
  hubDomain: text("hub_domain"),
  installedByAuthUserId: varchar("installed_by_auth_user_id"),
  refreshToken: text("refresh_token"),
  accessToken: text("access_token"),
  tokenExpiresAt: timestamp("token_expires_at"),
  lastTokenRefresh: timestamp("last_token_refresh"),
  lastError: text("last_error"),
  status: portalStatusEnum("status").notNull().default('disconnected'),
  isPrimary: boolean("is_primary").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const portalsRelations = relations(portals, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [portals.organizationId],
    references: [organizations.id],
  }),
  portalUsers: many(portalUsers),
  usageLogs: many(usageLogs),
  callEvents: many(callEvents),
  smsEvents: many(smsEvents),
  voicemails: many(voicemails),
}));

export const insertPortalSchema = createInsertSchema(portals).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPortal = z.infer<typeof insertPortalSchema>;
export type Portal = typeof portals.$inferSelect;

// Users Table
export const users = pgTable("users", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  role: userRoleEnum("role").notNull().default('agent'),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const usersRelations = relations(users, ({ many }) => ({
  portalUsers: many(portalUsers),
  numberAssignments: many(numberAssignments),
}));

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  organizationId: true,
  createdAt: true,
});
export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// Portal Users Mapping Table - maps organization memberships to HubSpot owner IDs per portal
export const portalUsers = pgTable("portal_users", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  portalId: uuid("portal_id").notNull().references(() => portals.id, { onDelete: 'cascade' }),
  // Legacy column - will be removed after migration
  internalUserId: uuid("internal_user_id").references(() => users.id, { onDelete: 'cascade' }),
  // New column - organization membership reference
  membershipId: uuid("membership_id").references(() => organizationMemberships.id, { onDelete: 'cascade' }),
  hubspotOwnerId: text("hubspot_owner_id").notNull(),
  hubspotOwnerName: text("hubspot_owner_name"),
  forwardingPhoneNumber: text("forwarding_phone_number"),
  forwardingAlertsEnabled: boolean("forwarding_alerts_enabled").default(true),
  cellOnlyMode: boolean("cell_only_mode").default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const portalUsersRelations = relations(portalUsers, ({ one }) => ({
  portal: one(portals, {
    fields: [portalUsers.portalId],
    references: [portals.id],
  }),
  // Legacy relation
  user: one(users, {
    fields: [portalUsers.internalUserId],
    references: [users.id],
  }),
  // New relation
  membership: one(organizationMemberships, {
    fields: [portalUsers.membershipId],
    references: [organizationMemberships.id],
  }),
}));

export const insertPortalUserSchema = createInsertSchema(portalUsers).omit({
  id: true,
  organizationId: true,
  createdAt: true,
});
export type InsertPortalUser = z.infer<typeof insertPortalUserSchema>;
export type PortalUser = typeof portalUsers.$inferSelect;

// Teams Table - Portal-specific teams for contact visibility control
export const teams = pgTable("teams", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  portalId: uuid("portal_id").notNull().references(() => portals.id, { onDelete: 'cascade' }),
  name: text("name").notNull(),
  description: text("description"),
  isAllContactsTeam: boolean("is_all_contacts_team").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const teamsRelations = relations(teams, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [teams.organizationId],
    references: [organizations.id],
  }),
  portal: one(portals, {
    fields: [teams.portalId],
    references: [portals.id],
  }),
  memberships: many(teamMemberships),
}));

export const insertTeamSchema = createInsertSchema(teams).omit({
  id: true,
  organizationId: true,
  createdAt: true,
});
export type InsertTeam = z.infer<typeof insertTeamSchema>;
export type Team = typeof teams.$inferSelect;

// Team Memberships Table - Links organization memberships to teams
export const teamMemberships = pgTable("team_memberships", {
  id: uuid("id").primaryKey().defaultRandom(),
  teamId: uuid("team_id").notNull().references(() => teams.id, { onDelete: 'cascade' }),
  membershipId: uuid("membership_id").notNull().references(() => organizationMemberships.id, { onDelete: 'cascade' }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const teamMembershipsRelations = relations(teamMemberships, ({ one }) => ({
  team: one(teams, {
    fields: [teamMemberships.teamId],
    references: [teams.id],
  }),
  membership: one(organizationMemberships, {
    fields: [teamMemberships.membershipId],
    references: [organizationMemberships.id],
  }),
}));

export const insertTeamMembershipSchema = createInsertSchema(teamMemberships).omit({
  id: true,
  createdAt: true,
});
export type InsertTeamMembership = z.infer<typeof insertTeamMembershipSchema>;
export type TeamMembership = typeof teamMemberships.$inferSelect;

// Number Assignments Table
export const numberAssignments = pgTable("number_assignments", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: 'cascade' }),
  phoneNumber: text("phone_number").notNull(),
  membershipId: uuid("membership_id").references(() => organizationMemberships.id, { onDelete: 'set null' }),
  brand: text("brand").notNull(),
  isTeamNumber: boolean("is_team_number").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => ({
  // Prevent duplicate (phone_number, brand) combinations
  // Cross-organization isolation enforced via transaction in createNumberAssignment
  phoneNumberBrandUnique: unique().on(table.phoneNumber, table.brand),
}));

export const numberAssignmentsRelations = relations(numberAssignments, ({ one }) => ({
  organization: one(organizations, {
    fields: [numberAssignments.organizationId],
    references: [organizations.id],
  }),
  membership: one(organizationMemberships, {
    fields: [numberAssignments.membershipId],
    references: [organizationMemberships.id],
  }),
}));

export const insertNumberAssignmentSchema = createInsertSchema(numberAssignments).omit({
  id: true,
  createdAt: true,
});
export type InsertNumberAssignment = z.infer<typeof insertNumberAssignmentSchema>;
export type NumberAssignment = typeof numberAssignments.$inferSelect;

// Routing Rules Table
export const routingRules = pgTable("routing_rules", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: 'cascade' }),
  brand: text("brand").notNull(),
  name: text("name").notNull(),
  ruleType: routingRuleTypeEnum("rule_type").notNull(),
  priority: integer("priority").notNull().default(0),
  enabled: boolean("enabled").notNull().default(true),
  conditions: text("conditions").notNull(),
  actions: text("actions").notNull(),
  description: text("description"),
  effectiveFrom: timestamp("effective_from"),
  effectiveTo: timestamp("effective_to"),
  lastUsed: timestamp("last_used"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const routingRulesRelations = relations(routingRules, ({ one }) => ({
  organization: one(organizations, {
    fields: [routingRules.organizationId],
    references: [organizations.id],
  }),
}));

export const insertRoutingRuleSchema = createInsertSchema(routingRules).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  lastUsed: true,
});
export type InsertRoutingRule = z.infer<typeof insertRoutingRuleSchema>;
export type RoutingRule = typeof routingRules.$inferSelect;

// Usage Logs Table (for billing)
export const usageLogs = pgTable("usage_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  portalId: uuid("portal_id").references(() => portals.id),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  eventType: eventTypeEnum("event_type").notNull(),
  twilioSid: text("twilio_sid").notNull(),
  durationSeconds: integer("duration_seconds"),
  segments: integer("segments"),
  twilioCost: decimal("twilio_cost", { precision: 10, scale: 4 }).notNull().default('0'),
  billableUsageCost: decimal("billable_usage_cost", { precision: 10, scale: 4 }).notNull().default('0'),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const usageLogsRelations = relations(usageLogs, ({ one }) => ({
  portal: one(portals, {
    fields: [usageLogs.portalId],
    references: [portals.id],
  }),
}));

export const insertUsageLogSchema = createInsertSchema(usageLogs).omit({
  id: true,
});
export type InsertUsageLog = z.infer<typeof insertUsageLogSchema>;
export type UsageLog = typeof usageLogs.$inferSelect;

// Call Events Table
export const callEvents = pgTable("call_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  callSid: text("call_sid").notNull().unique(),
  direction: text("direction").notNull(),
  fromNumber: text("from_number").notNull(),
  toNumber: text("to_number").notNull(),
  userId: uuid("user_id").references(() => users.id),
  portalId: uuid("portal_id").references(() => portals.id),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  recordingUrl: text("recording_url"),
  status: callStatusEnum("status").notNull(),
  durationSeconds: integer("duration_seconds"),
  duration: integer("duration").default(0),
  // Set when the call was placed/answered inside HubSpot's calling widget.
  // HubSpot created the engagement, so we update it instead of creating a duplicate.
  hubspotEngagementId: text("hubspot_engagement_id"),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const callEventsRelations = relations(callEvents, ({ one }) => ({
  portal: one(portals, {
    fields: [callEvents.portalId],
    references: [portals.id],
  }),
  user: one(users, {
    fields: [callEvents.userId],
    references: [users.id],
  }),
}));

export const insertCallEventSchema = createInsertSchema(callEvents).omit({
  id: true,
});
export type InsertCallEvent = z.infer<typeof insertCallEventSchema>;
export type CallEvent = typeof callEvents.$inferSelect;

// SMS Events Table
export const smsEvents = pgTable("sms_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageSid: text("message_sid").notNull().unique(),
  direction: text("direction").notNull(),
  fromNumber: text("from_number").notNull(),
  toNumber: text("to_number").notNull(),
  userId: uuid("user_id").references(() => users.id),
  portalId: uuid("portal_id").references(() => portals.id),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  messageBody: text("message_body").notNull(),
  status: text("status").notNull(),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const smsEventsRelations = relations(smsEvents, ({ one }) => ({
  portal: one(portals, {
    fields: [smsEvents.portalId],
    references: [portals.id],
  }),
  user: one(users, {
    fields: [smsEvents.userId],
    references: [users.id],
  }),
}));

export const insertSmsEventSchema = createInsertSchema(smsEvents).omit({
  id: true,
});
export type InsertSmsEvent = z.infer<typeof insertSmsEventSchema>;
export type SmsEvent = typeof smsEvents.$inferSelect;

// Transcription status enum
export const transcriptionStatusEnum = pgEnum('transcription_status', ['pending', 'in_progress', 'completed', 'failed', 'disabled']);

// Voicemails Table - stores voicemail recordings from Twilio Studio
export const voicemails = pgTable("voicemails", {
  id: uuid("id").primaryKey().defaultRandom(),
  recordingSid: text("recording_sid").notNull().unique(),
  fromNumber: text("from_number").notNull(),
  toNumber: text("to_number").notNull(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  portalId: uuid("portal_id").references(() => portals.id),
  userId: uuid("user_id").references(() => users.id),
  // Link to voicemail box (null = legacy/unassigned voicemails)
  voicemailBoxId: uuid("voicemail_box_id"),
  recordingUrl: text("recording_url").notNull(),
  transcription: text("transcription"),
  transcriptionStatus: transcriptionStatusEnum("transcription_status").default('disabled'),
  transcriptionSid: text("transcription_sid"),
  durationSeconds: integer("duration_seconds"),
  notifiedAt: timestamp("notified_at"),
  isDeleted: boolean("is_deleted").default(false),
  deletedAt: timestamp("deleted_at"),
  deletedByMembershipId: uuid("deleted_by_membership_id"),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const voicemailsRelations = relations(voicemails, ({ one }) => ({
  portal: one(portals, {
    fields: [voicemails.portalId],
    references: [portals.id],
  }),
  user: one(users, {
    fields: [voicemails.userId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [voicemails.organizationId],
    references: [organizations.id],
  }),
}));

export const insertVoicemailSchema = createInsertSchema(voicemails).omit({
  id: true,
});
export type InsertVoicemail = z.infer<typeof insertVoicemailSchema>;
export type Voicemail = typeof voicemails.$inferSelect;

// Call Logs Table - stores call status callbacks from Twilio webhooks
export const callLogs = pgTable("call_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  callSid: text("call_sid").notNull().unique(),
  callStatus: text("call_status").notNull(),
  callDuration: integer("call_duration"),
  recordingUrl: text("recording_url"),
  fromNumber: text("from_number").notNull(),
  toNumber: text("to_number").notNull(),
  direction: text("direction"),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  portalId: uuid("portal_id").references(() => portals.id),
  userId: uuid("user_id").references(() => users.id),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
});

export const callLogsRelations = relations(callLogs, ({ one }) => ({
  portal: one(portals, {
    fields: [callLogs.portalId],
    references: [portals.id],
  }),
  user: one(users, {
    fields: [callLogs.userId],
    references: [users.id],
  }),
  organization: one(organizations, {
    fields: [callLogs.organizationId],
    references: [organizations.id],
  }),
}));

export const insertCallLogSchema = createInsertSchema(callLogs).omit({
  id: true,
});
export type InsertCallLog = z.infer<typeof insertCallLogSchema>;
export type CallLog = typeof callLogs.$inferSelect;

// Billing Configuration Table (singleton-style, stores system-wide billing config)
export const billingConfig = pgTable("billing_config", {
  id: uuid("id").primaryKey().defaultRandom(),
  licenseFee: decimal("license_fee", { precision: 10, scale: 2 }).notNull().default('500'),
  voiceRate: decimal("voice_rate", { precision: 10, scale: 4 }).notNull().default('0.05'),
  smsRate: decimal("sms_rate", { precision: 10, scale: 4 }).notNull().default('0.02'),
  billingMode: text("billing_mode").notNull().default('custom'),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const insertBillingConfigSchema = createInsertSchema(billingConfig).omit({
  id: true,
  updatedAt: true,
});
export type InsertBillingConfig = z.infer<typeof insertBillingConfigSchema>;
export type BillingConfig = typeof billingConfig.$inferSelect;

// Failed Events Table (for retry mechanism)
export const failedEvents = pgTable("failed_events", {
  id: uuid("id").primaryKey().defaultRandom(),
  eventType: text("event_type").notNull(),
  portalId: uuid("portal_id").notNull().references(() => portals.id),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id),
  payload: text("payload").notNull(),
  errorMessage: text("error_message"),
  retryCount: integer("retry_count").notNull().default(0),
  nextRetryAt: timestamp("next_retry_at"),
  status: text("status").notNull().default('pending'),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const failedEventsRelations = relations(failedEvents, ({ one }) => ({
  portal: one(portals, {
    fields: [failedEvents.portalId],
    references: [portals.id],
  }),
}));

export const insertFailedEventSchema = createInsertSchema(failedEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertFailedEvent = z.infer<typeof insertFailedEventSchema>;
export type FailedEvent = typeof failedEvents.$inferSelect;

// SMS Campaigns Table
export const smsCampaigns = pgTable("sms_campaigns", {
  id: uuid("id").primaryKey().defaultRandom(),
  portalId: uuid("portal_id").notNull().references(() => portals.id),
  fromNumber: text("from_number").notNull(),
  messageTemplate: text("message_template").notNull(),
  hubspotListId: text("hubspot_list_id"),
  hubspotListName: text("hubspot_list_name"),
  status: smsCampaignStatusEnum("status").notNull().default('draft'),
  totalRecipients: integer("total_recipients").notNull().default(0),
  sentCount: integer("sent_count").notNull().default(0),
  failedCount: integer("failed_count").notNull().default(0),
  estimatedCost: decimal("estimated_cost", { precision: 10, scale: 2 }),
  actualCost: decimal("actual_cost", { precision: 10, scale: 2 }).default('0'),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  startedAt: timestamp("started_at"),
  completedAt: timestamp("completed_at"),
});

export const smsCampaignsRelations = relations(smsCampaigns, ({ one, many }) => ({
  portal: one(portals, {
    fields: [smsCampaigns.portalId],
    references: [portals.id],
  }),
  recipients: many(smsCampaignRecipients),
}));

export const insertSmsCampaignSchema = createInsertSchema(smsCampaigns).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  startedAt: true,
  completedAt: true,
});
export type InsertSmsCampaign = z.infer<typeof insertSmsCampaignSchema>;
export type SmsCampaign = typeof smsCampaigns.$inferSelect;

// SMS Campaign Recipients Table
export const smsCampaignRecipients = pgTable("sms_campaign_recipients", {
  id: uuid("id").primaryKey().defaultRandom(),
  campaignId: uuid("campaign_id").notNull().references(() => smsCampaigns.id, { onDelete: 'cascade' }),
  hubspotContactId: text("hubspot_contact_id").notNull(),
  phoneNumber: text("phone_number").notNull(),
  contactName: text("contact_name"),
  personalizedMessage: text("personalized_message").notNull(),
  status: recipientStatusEnum("status").notNull().default('pending'),
  errorMessage: text("error_message"),
  twilioMessageSid: text("twilio_message_sid"),
  cost: decimal("cost", { precision: 10, scale: 4 }),
  sentAt: timestamp("sent_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const smsCampaignRecipientsRelations = relations(smsCampaignRecipients, ({ one }) => ({
  campaign: one(smsCampaigns, {
    fields: [smsCampaignRecipients.campaignId],
    references: [smsCampaigns.id],
  }),
}));

export const insertSmsCampaignRecipientSchema = createInsertSchema(smsCampaignRecipients).omit({
  id: true,
  createdAt: true,
  sentAt: true,
});
export type InsertSmsCampaignRecipient = z.infer<typeof insertSmsCampaignRecipientSchema>;
export type SmsCampaignRecipient = typeof smsCampaignRecipients.$inferSelect;

// ===== SMS/MMS CONVERSATION SYSTEM =====

// Message Status Enum
export const messageStatusEnum = pgEnum('message_status', ['queued', 'sending', 'sent', 'delivered', 'undelivered', 'failed', 'read']);

// Conversations Table - Groups messages by phone number/contact
export const conversations = pgTable("conversations", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  portalId: uuid("portal_id").references(() => portals.id),
  phoneNumber: text("phone_number").notNull(),
  ourNumber: text("our_number"),
  contactName: text("contact_name"),
  hubspotContactId: text("hubspot_contact_id"),
  lastMessageAt: timestamp("last_message_at").notNull().defaultNow(),
  lastMessagePreview: text("last_message_preview"),
  unreadCount: integer("unread_count").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  uniqueIndex("conversations_unique_org_phone_our_number_idx")
    .on(table.organizationId, table.phoneNumber, table.ourNumber)
    .where(sql`our_number IS NOT NULL`),
  uniqueIndex("conversations_unique_org_phone_null_our_number_idx")
    .on(table.organizationId, table.phoneNumber)
    .where(sql`our_number IS NULL`),
]);

export const conversationsRelations = relations(conversations, ({ one, many }) => ({
  portal: one(portals, {
    fields: [conversations.portalId],
    references: [portals.id],
  }),
  messages: many(messages),
}));

export const insertConversationSchema = createInsertSchema(conversations).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertConversation = z.infer<typeof insertConversationSchema>;
export type Conversation = typeof conversations.$inferSelect;

// Messages Table - Individual SMS/MMS messages
export const messages = pgTable("messages", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  messageSid: text("message_sid").unique(),
  direction: text("direction").notNull(),
  fromNumber: text("from_number").notNull(),
  toNumber: text("to_number").notNull(),
  body: text("body"),
  status: messageStatusEnum("status").notNull().default('queued'),
  userId: uuid("user_id").references(() => users.id),
  portalId: uuid("portal_id").references(() => portals.id),
  errorCode: text("error_code"),
  errorMessage: text("error_message"),
  numMedia: integer("num_media").default(0),
  timestamp: timestamp("timestamp").notNull().defaultNow(),
  deliveredAt: timestamp("delivered_at"),
  readAt: timestamp("read_at"),
});

export const messagesRelations = relations(messages, ({ one, many }) => ({
  conversation: one(conversations, {
    fields: [messages.conversationId],
    references: [conversations.id],
  }),
  portal: one(portals, {
    fields: [messages.portalId],
    references: [portals.id],
  }),
  user: one(users, {
    fields: [messages.userId],
    references: [users.id],
  }),
  media: many(messageMedia),
}));

export const insertMessageSchema = createInsertSchema(messages).omit({
  id: true,
  organizationId: true,
  timestamp: true,
});
export type InsertMessage = z.infer<typeof insertMessageSchema>;
export type Message = typeof messages.$inferSelect;

// Message Media Table - MMS attachments (images, videos, PDFs, etc.)
export const messageMedia = pgTable("message_media", {
  id: uuid("id").primaryKey().defaultRandom(),
  messageId: uuid("message_id").notNull().references(() => messages.id, { onDelete: 'cascade' }),
  contentType: text("content_type").notNull(),
  url: text("url").notNull(),
  size: integer("size"),
  filename: text("filename"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const messageMediaRelations = relations(messageMedia, ({ one }) => ({
  message: one(messages, {
    fields: [messageMedia.messageId],
    references: [messages.id],
  }),
}));

export const insertMessageMediaSchema = createInsertSchema(messageMedia).omit({
  id: true,
  createdAt: true,
});
export type InsertMessageMedia = z.infer<typeof insertMessageMediaSchema>;
export type MessageMedia = typeof messageMedia.$inferSelect;

// IVR Flow Status Enum
export const ivrFlowStatusEnum = pgEnum('ivr_flow_status', ['draft', 'published', 'archived']);

// IVR Node Type Enum
export const ivrNodeTypeEnum = pgEnum('ivr_node_type', ['start', 'menu', 'forward', 'voicemail', 'queue', 'hangup', 'condition', 'prompt', 'directory']);

// IVR Flows Table - Stores IVR flow definitions
export const ivrFlows = pgTable("ivr_flows", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").references(() => organizations.id, { onDelete: 'cascade' }),
  name: text("name").notNull(),
  description: text("description"),
  portalId: uuid("portal_id").references(() => portals.id, { onDelete: 'set null' }),
  phoneNumber: text("phone_number"),
  status: ivrFlowStatusEnum("status").notNull().default('draft'),
  publishedVersion: integer("published_version"),
  createdByMembershipId: uuid("created_by_membership_id").references(() => organizationMemberships.id, { onDelete: 'set null' }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  publishedAt: timestamp("published_at"),
  studioFlowSid: text("studio_flow_sid"),
  deployedAt: timestamp("deployed_at"),
});

export const ivrFlowsRelations = relations(ivrFlows, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [ivrFlows.organizationId],
    references: [organizations.id],
  }),
  portal: one(portals, {
    fields: [ivrFlows.portalId],
    references: [portals.id],
  }),
  creatorMembership: one(organizationMemberships, {
    fields: [ivrFlows.createdByMembershipId],
    references: [organizationMemberships.id],
  }),
  nodes: many(ivrNodes),
  edges: many(ivrEdges),
}));

export const insertIvrFlowSchema = createInsertSchema(ivrFlows).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertIvrFlow = z.infer<typeof insertIvrFlowSchema>;
export type IvrFlow = typeof ivrFlows.$inferSelect;

// IVR Flow Versions Table - Snapshots of flow state for version history
export const ivrFlowVersions = pgTable("ivr_flow_versions", {
  id: uuid("id").primaryKey().defaultRandom(),
  flowId: uuid("flow_id").notNull().references(() => ivrFlows.id, { onDelete: 'cascade' }),
  organizationId: uuid("organization_id").notNull(),
  versionNumber: integer("version_number").notNull(),
  flowName: text("flow_name").notNull(),
  flowDescription: text("flow_description"),
  flowStatus: ivrFlowStatusEnum("flow_status").notNull(),
  nodes: jsonb("nodes").notNull().$type<any[]>(),
  edges: jsonb("edges").notNull().$type<any[]>(),
  createdByMembershipId: uuid("created_by_membership_id").references(() => organizationMemberships.id, { onDelete: 'set null' }),
  triggerType: text("trigger_type").notNull(),
  notes: text("notes"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const ivrFlowVersionsRelations = relations(ivrFlowVersions, ({ one }) => ({
  flow: one(ivrFlows, {
    fields: [ivrFlowVersions.flowId],
    references: [ivrFlows.id],
  }),
  creatorMembership: one(organizationMemberships, {
    fields: [ivrFlowVersions.createdByMembershipId],
    references: [organizationMemberships.id],
  }),
}));

export const insertIvrFlowVersionSchema = createInsertSchema(ivrFlowVersions).omit({
  id: true,
  createdAt: true,
});
export type InsertIvrFlowVersion = z.infer<typeof insertIvrFlowVersionSchema>;
export type IvrFlowVersion = typeof ivrFlowVersions.$inferSelect;

// IVR Nodes Table - Individual nodes in a flow
export const ivrNodes = pgTable("ivr_nodes", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  flowId: uuid("flow_id").notNull().references(() => ivrFlows.id, { onDelete: 'cascade' }),
  nodeType: ivrNodeTypeEnum("node_type").notNull(),
  label: text("label").notNull(),
  config: jsonb("config").notNull().$type<Record<string, any>>(),
  positionX: decimal("position_x").notNull(),
  positionY: decimal("position_y").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const ivrNodesRelations = relations(ivrNodes, ({ one, many }) => ({
  flow: one(ivrFlows, {
    fields: [ivrNodes.flowId],
    references: [ivrFlows.id],
  }),
  edgesFrom: many(ivrEdges, { relationName: "sourceNode" }),
  edgesTo: many(ivrEdges, { relationName: "targetNode" }),
}));

export const insertIvrNodeSchema = createInsertSchema(ivrNodes).omit({
  id: true,
  organizationId: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertIvrNode = z.infer<typeof insertIvrNodeSchema>;
export type IvrNode = typeof ivrNodes.$inferSelect;

// IVR Edges Table - Connections between nodes
export const ivrEdges = pgTable("ivr_edges", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull(),
  flowId: uuid("flow_id").notNull().references(() => ivrFlows.id, { onDelete: 'cascade' }),
  sourceNodeId: uuid("source_node_id").notNull().references(() => ivrNodes.id, { onDelete: 'cascade' }),
  targetNodeId: uuid("target_node_id").notNull().references(() => ivrNodes.id, { onDelete: 'cascade' }),
  label: text("label"),
  eventType: text("event_type"),
  condition: jsonb("condition").$type<Record<string, any>>(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const ivrEdgesRelations = relations(ivrEdges, ({ one }) => ({
  flow: one(ivrFlows, {
    fields: [ivrEdges.flowId],
    references: [ivrFlows.id],
  }),
  sourceNode: one(ivrNodes, {
    fields: [ivrEdges.sourceNodeId],
    references: [ivrNodes.id],
    relationName: "sourceNode",
  }),
  targetNode: one(ivrNodes, {
    fields: [ivrEdges.targetNodeId],
    references: [ivrNodes.id],
    relationName: "targetNode",
  }),
}));

export const insertIvrEdgeSchema = createInsertSchema(ivrEdges).omit({
  id: true,
  organizationId: true,
  createdAt: true,
});
export type InsertIvrEdge = z.infer<typeof insertIvrEdgeSchema>;
export type IvrEdge = typeof ivrEdges.$inferSelect;

// ===== ORGANIZATION TWILIO CONFIGURATION =====
// Stores per-org Twilio subaccount settings for multi-tenant telephony

export const twilioConfigStatusEnum = pgEnum('twilio_config_status', ['active', 'pending', 'error', 'disabled']);

export const organizationTwilioConfigs = pgTable("organization_twilio_configs", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }).unique(),
  subaccountSid: text("subaccount_sid"),
  subaccountAuthToken: text("subaccount_auth_token"),
  twimlAppSid: text("twiml_app_sid"),
  messagingServiceSid: text("messaging_service_sid"),
  a2pCampaignSid: text("a2p_campaign_sid"),
  a2pBrandSid: text("a2p_brand_sid"),
  // Voice SDK credentials created inside the org's subaccount
  apiKeySid: text("api_key_sid"),
  apiKeySecret: text("api_key_secret"),
  // US texting (A2P 10DLC) registration: form answers, Twilio SIDs, status
  textingRegistration: jsonb("texting_registration"),
  voiceWebhookUrl: text("voice_webhook_url"),
  smsWebhookUrl: text("sms_webhook_url"),
  statusCallbackUrl: text("status_callback_url"),
  status: twilioConfigStatusEnum("status").notNull().default('pending'),
  lastValidatedAt: timestamp("last_validated_at"),
  lastError: text("last_error"),
  usesMasterAccount: boolean("uses_master_account").notNull().default(true),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const organizationTwilioConfigsRelations = relations(organizationTwilioConfigs, ({ one }) => ({
  organization: one(organizations, {
    fields: [organizationTwilioConfigs.organizationId],
    references: [organizations.id],
  }),
}));

export const insertOrganizationTwilioConfigSchema = createInsertSchema(organizationTwilioConfigs).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertOrganizationTwilioConfig = z.infer<typeof insertOrganizationTwilioConfigSchema>;
export type OrganizationTwilioConfig = typeof organizationTwilioConfigs.$inferSelect;

// ===== IMPERSONATION AUDIT LOG =====
// Tracks all admin impersonation sessions for security audit

export const impersonationActionEnum = pgEnum('impersonation_action', ['start', 'end']);

export const impersonationLogs = pgTable("impersonation_logs", {
  id: uuid("id").primaryKey().defaultRandom(),
  adminUserId: varchar("admin_user_id").notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  targetUserId: varchar("target_user_id").notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  action: impersonationActionEnum("action").notNull(),
  ipAddress: varchar("ip_address"),
  userAgent: text("user_agent"),
  reason: text("reason"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});

export const impersonationLogsRelations = relations(impersonationLogs, ({ one }) => ({
  adminUser: one(authUsers, {
    fields: [impersonationLogs.adminUserId],
    references: [authUsers.id],
    relationName: "adminUser",
  }),
  targetUser: one(authUsers, {
    fields: [impersonationLogs.targetUserId],
    references: [authUsers.id],
    relationName: "targetUser",
  }),
}));

export const insertImpersonationLogSchema = createInsertSchema(impersonationLogs).omit({
  id: true,
  createdAt: true,
});
export type InsertImpersonationLog = z.infer<typeof insertImpersonationLogSchema>;
export type ImpersonationLog = typeof impersonationLogs.$inferSelect;

// ===== PORTAL VOICEMAIL SETTINGS =====
// Configurable voicemail settings per portal (with optional team-level overrides)

export const voicemailVoiceEnum = pgEnum('voicemail_voice', ['alice', 'man', 'woman', 'Polly.Joanna', 'Polly.Matthew', 'Polly.Amy', 'Polly.Brian']);

export const portalVoicemailSettings = pgTable("portal_voicemail_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  portalId: uuid("portal_id").notNull().references(() => portals.id, { onDelete: 'cascade' }),
  teamId: uuid("team_id").references(() => teams.id, { onDelete: 'cascade' }),
  voicemailEnabled: boolean("voicemail_enabled").notNull().default(true),
  queueTimeoutSeconds: integer("queue_timeout_seconds").notNull().default(30),
  greetingTtsText: text("greeting_tts_text").default('Please leave a message after the beep. Press any key when finished.'),
  greetingVoice: voicemailVoiceEnum("greeting_voice").default('Polly.Joanna'),
  maxRecordingSeconds: integer("max_recording_seconds").notNull().default(180),
  emailNotificationsEnabled: boolean("email_notifications_enabled").notNull().default(false),
  notificationRecipientEmails: text("notification_recipient_emails").array(),
  transcriptionEnabled: boolean("transcription_enabled").notNull().default(false),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  unique().on(table.portalId, table.teamId),
]);

export const portalVoicemailSettingsRelations = relations(portalVoicemailSettings, ({ one }) => ({
  portal: one(portals, {
    fields: [portalVoicemailSettings.portalId],
    references: [portals.id],
  }),
  team: one(teams, {
    fields: [portalVoicemailSettings.teamId],
    references: [teams.id],
  }),
}));

export const insertPortalVoicemailSettingsSchema = createInsertSchema(portalVoicemailSettings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPortalVoicemailSettings = z.infer<typeof insertPortalVoicemailSettingsSchema>;
export type PortalVoicemailSettings = typeof portalVoicemailSettings.$inferSelect;

// ===== VOICEMAIL BOXES =====
// Different types of voicemail boxes: team (shared), ivr (department), number (phone-specific), personal (user)

export const voicemailBoxTypeEnum = pgEnum('voicemail_box_type', ['team', 'ivr', 'number', 'personal']);

export const voicemailBoxes = pgTable("voicemail_boxes", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  name: text("name").notNull(),
  description: text("description"),
  boxType: voicemailBoxTypeEnum("box_type").notNull(),
  // For team boxes - links to a team
  teamId: uuid("team_id").references(() => teams.id, { onDelete: 'cascade' }),
  // For IVR boxes - links to an IVR node (e.g., "Sales VM", "Service VM")
  ivrNodeId: uuid("ivr_node_id").references(() => ivrNodes.id, { onDelete: 'set null' }),
  // For number boxes - links to a specific phone number
  phoneNumber: text("phone_number"),
  // For personal boxes - links to a user membership
  membershipId: uuid("membership_id").references(() => organizationMemberships.id, { onDelete: 'cascade' }),
  // Voicemail settings (can override portal defaults)
  greetingTtsText: text("greeting_tts_text"),
  greetingVoice: voicemailVoiceEnum("greeting_voice"),
  maxRecordingSeconds: integer("max_recording_seconds"),
  emailNotificationsEnabled: boolean("email_notifications_enabled"),
  notificationEmails: text("notification_emails").array(),
  transcriptionEnabled: boolean("transcription_enabled"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const voicemailBoxesRelations = relations(voicemailBoxes, ({ one, many }) => ({
  organization: one(organizations, {
    fields: [voicemailBoxes.organizationId],
    references: [organizations.id],
  }),
  team: one(teams, {
    fields: [voicemailBoxes.teamId],
    references: [teams.id],
  }),
  ivrNode: one(ivrNodes, {
    fields: [voicemailBoxes.ivrNodeId],
    references: [ivrNodes.id],
  }),
  membership: one(organizationMemberships, {
    fields: [voicemailBoxes.membershipId],
    references: [organizationMemberships.id],
  }),
}));

export const insertVoicemailBoxSchema = createInsertSchema(voicemailBoxes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertVoicemailBox = z.infer<typeof insertVoicemailBoxSchema>;
export type VoicemailBox = typeof voicemailBoxes.$inferSelect;

// ===== PUSH SUBSCRIPTIONS =====
// Store web push notification subscriptions for users

export const pushSubscriptions = pgTable("push_subscriptions", {
  id: uuid("id").primaryKey().defaultRandom(),
  authUserId: varchar("auth_user_id").notNull().references(() => authUsers.id, { onDelete: 'cascade' }),
  endpoint: text("endpoint").notNull(),
  p256dhKey: text("p256dh_key").notNull(),
  authKey: text("auth_key").notNull(),
  userAgent: text("user_agent"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  unique().on(table.authUserId, table.endpoint),
  index("push_subscriptions_user_idx").on(table.authUserId),
]);

export const pushSubscriptionsRelations = relations(pushSubscriptions, ({ one }) => ({
  authUser: one(authUsers, {
    fields: [pushSubscriptions.authUserId],
    references: [authUsers.id],
  }),
}));

export const insertPushSubscriptionSchema = createInsertSchema(pushSubscriptions).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertPushSubscription = z.infer<typeof insertPushSubscriptionSchema>;
export type PushSubscription = typeof pushSubscriptions.$inferSelect;

// SMS Relay Mappings - tracks conversation routing for SMS text forwarding replies
export const smsRelayMappings = pgTable("sms_relay_mappings", {
  id: uuid("id").primaryKey().defaultRandom(),
  membershipId: uuid("membership_id").notNull().references(() => organizationMemberships.id, { onDelete: 'cascade' }),
  userPersonalPhone: text("user_personal_phone").notNull(),
  contactPhone: text("contact_phone").notNull(),
  ourNumber: text("our_number").notNull(),
  conversationId: uuid("conversation_id").notNull().references(() => conversations.id, { onDelete: 'cascade' }),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  lastMessageAt: timestamp("last_message_at").notNull().defaultNow(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("sms_relay_user_phone_idx").on(table.userPersonalPhone),
  unique().on(table.membershipId, table.contactPhone, table.ourNumber),
]);

export const smsRelayMappingsRelations = relations(smsRelayMappings, ({ one }) => ({
  membership: one(organizationMemberships, {
    fields: [smsRelayMappings.membershipId],
    references: [organizationMemberships.id],
  }),
  conversation: one(conversations, {
    fields: [smsRelayMappings.conversationId],
    references: [conversations.id],
  }),
  organization: one(organizations, {
    fields: [smsRelayMappings.organizationId],
    references: [organizations.id],
  }),
}));

export const insertSmsRelayMappingSchema = createInsertSchema(smsRelayMappings).omit({
  id: true,
  createdAt: true,
});
export type InsertSmsRelayMapping = z.infer<typeof insertSmsRelayMappingSchema>;
export type SmsRelayMapping = typeof smsRelayMappings.$inferSelect;

// ===== SELF-SERVE BILLING (Stripe) =====
// An org is billed only when it has a row here. Orgs without a row are
// unmetered (existing managed customers). Money is stored in cents.
export const orgBilling = pgTable("org_billing", {
  organizationId: uuid("organization_id").primaryKey().references(() => organizations.id, { onDelete: 'cascade' }),
  plan: text("plan").notNull().default('starter'), // starter | pro
  interval: text("interval").notNull().default('month'), // month | year
  status: text("status").notNull().default('incomplete'), // incomplete | active | past_due | canceled | exempt
  seats: integer("seats").notNull().default(1),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  stripeSubscriptionItemId: text("stripe_subscription_item_id"),
  stripePaymentMethodId: text("stripe_payment_method_id"),
  balanceCents: integer("balance_cents").notNull().default(0),
  autoTopupEnabled: boolean("auto_topup_enabled").notNull().default(true),
  topupThresholdCents: integer("topup_threshold_cents").notNull().default(1000),
  topupAmountCents: integer("topup_amount_cents").notNull().default(5000),
  lastTopupAttemptAt: timestamp("last_topup_attempt_at"),
  lastTopupError: text("last_topup_error"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});
export type OrgBilling = typeof orgBilling.$inferSelect;

// Pooled usage per org per calendar month (UTC), e.g. period '2026-11'.
export const orgUsagePeriods = pgTable("org_usage_periods", {
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  period: text("period").notNull(),
  minutes: integer("minutes").notNull().default(0),
  texts: integer("texts").notNull().default(0),
  overageCents: integer("overage_cents").notNull().default(0),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (table) => [
  unique().on(table.organizationId, table.period),
]);
export type OrgUsagePeriod = typeof orgUsagePeriods.$inferSelect;

// Usage-balance ledger: deposits, top-ups, overage debits, manual credits.
export const walletTransactions = pgTable("wallet_transactions", {
  id: uuid("id").primaryKey().defaultRandom(),
  organizationId: uuid("organization_id").notNull().references(() => organizations.id, { onDelete: 'cascade' }),
  kind: text("kind").notNull(), // deposit | topup | overage | credit | adjustment
  amountCents: integer("amount_cents").notNull(), // + adds to balance, - spends
  balanceAfterCents: integer("balance_after_cents").notNull(),
  description: text("description"),
  stripeRef: text("stripe_ref"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (table) => [
  index("wallet_transactions_org_idx").on(table.organizationId, table.createdAt),
  uniqueIndex("wallet_transactions_stripe_ref_idx").on(table.stripeRef),
]);
export type WalletTransaction = typeof walletTransactions.$inferSelect;
