import { and, eq, inArray, sql } from "drizzle-orm";
import { db } from "./db";
import { conversations, messages, messageMedia, numberAssignments } from "@shared/schema";
import { storage } from "./storage";
import { twilioService } from "./twilio-service";
import { routingService } from "./routing-service";
import {
  RECOVERY_START, RECOVERY_END, RECOVERY_EXPIRES, selectRecoveryCandidates,
} from "./sms-recovery-policy";

// Temporary, import-only recovery. Never call inbound webhooks, SMS relay,
// message sending, billing, or HubSpot note creation from this job.
// It runs after the server is listening, never in development, and expires.
export async function recoverOutageSms(): Promise<void> {
  if (process.env.NODE_ENV !== "production" || new Date() > RECOVERY_EXPIRES) return;

  const counts = { scanned: 0, existing: 0, imported: 0, held: 0, failed: 0 };
  console.log(`[SMS Recovery] Starting import-only recovery ${RECOVERY_START.toISOString()} to ${RECOVERY_END.toISOString()}`);
  const assignments = await db.select().from(numberAssignments);
  const accounts = new Map<string, {
    client: NonNullable<ReturnType<typeof twilioService.getClientByOrgId>>;
    numbers: Set<string>;
  }>();
  for (const assignment of assignments) {
    if (!assignment.organizationId) continue;
    const client = twilioService.getClientByOrgId(assignment.organizationId);
    if (!client) throw new Error("Recovery account is not configured");
    let account = accounts.get(client.accountSid);
    if (!account) {
      account = { client, numbers: new Set() };
      accounts.set(client.accountSid, account);
    }
    account.numbers.add(assignment.phoneNumber);
  }

  for (const { client, numbers } of Array.from(accounts.values())) {
    for (const number of Array.from(numbers)) {
      // Twilio's date filters use UTC days, so apply exact bounds locally too.
      // A full-cap result is an error, not silently truncated recovery.
      const history = await client.messages.list({
        to: number,
        dateSentAfter: new Date("2026-10-05T00:00:00Z"),
        dateSentBefore: new Date("2026-10-07T00:00:00Z"),
        limit: 10000,
      });
      if (history.length >= 10000) throw new Error("Recovery history cap reached");
      const windowMessages = selectRecoveryCandidates(history, numbers, new Set());
      counts.scanned += windowMessages.length;
      if (!windowMessages.length) continue;
      const existing = await db.select({ sid: messages.messageSid }).from(messages)
        .where(inArray(messages.messageSid, windowMessages.map(m => m.sid)));
      const existingSids = new Set(existing.map(m => m.sid!));
      counts.existing += existingSids.size;
      const missing = selectRecoveryCandidates(windowMessages, numbers, existingSids);

      for (const message of missing) {
        try {
          // Staff replies to SMS forwarding may represent outbound instructions.
          // Keep these for review rather than importing or sending them.
          if (await storage.getSmsRelayMapping(message.from, message.to)) {
            counts.held++;
            console.log(`[SMS Recovery] Held relay reply ${message.sid}`);
            continue;
          }
          const context = await routingService.determineRoutingContext(message.from, message.to);
          if (!context.organizationId || !context.numberAssignment || !context.portal ||
              context.numberAssignment.organizationId !== context.organizationId ||
              context.portal.organizationId !== context.organizationId) {
            counts.held++;
            console.log(`[SMS Recovery] Held unroutable message ${message.sid}`);
            continue;
          }
          // Shared numbers must not be assigned to an arbitrary brand when no
          // matching contact or existing conversation identifies the org.
          const assignedOrgs = new Set(assignments.filter(a => a.phoneNumber === number)
            .map(a => a.organizationId));
          if (assignedOrgs.size > 1 && !context.contact) {
            counts.held++;
            console.log(`[SMS Recovery] Held ambiguous shared-number message ${message.sid}`);
            continue;
          }
          const mediaCount = Number(message.numMedia || 0);
          const media = mediaCount > 0
            ? await client.messages(message.sid).media.list({ limit: 1000 })
            : [];
          if (media.length !== mediaCount) throw new Error("Incomplete MMS attachment history");
          const timestamp = message.dateSent || message.dateCreated;
          const organizationId = context.organizationId;
          const portalId = context.portal.id;
          const imported = await db.transaction(async (tx) => {
            // Serialize recovery attempts. Unique message_sid also protects
            // against a simultaneous ordinary webhook.
            await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${message.sid}))`);
            const [alreadyStored] = await tx.select({ id: messages.id }).from(messages)
              .where(eq(messages.messageSid, message.sid));
            if (alreadyStored) return false;

            await tx.insert(conversations).values({
              organizationId, portalId, phoneNumber: message.from, ourNumber: message.to,
              lastMessageAt: timestamp, lastMessagePreview: message.body || "[Media]",
              unreadCount: 0,
            }).onConflictDoNothing();
            const [conversation] = await tx.select().from(conversations).where(and(
              eq(conversations.organizationId, organizationId),
              eq(conversations.phoneNumber, message.from),
              eq(conversations.ourNumber, message.to),
            )).for("update");
            if (!conversation) throw new Error("Recovery conversation not found");

            const [inserted] = await tx.insert(messages).values({
              organizationId, conversationId: conversation.id,
              messageSid: message.sid, direction: "inbound",
              fromNumber: message.from, toNumber: message.to, body: message.body,
              status: "delivered", userId: null, portalId,
              numMedia: mediaCount, timestamp,
              errorCode: message.errorCode ? String(message.errorCode) : null,
              errorMessage: message.errorMessage,
            }).onConflictDoNothing({ target: messages.messageSid }).returning({ id: messages.id });
            if (!inserted) return false;

            if (media.length) {
              await tx.insert(messageMedia).values(media.map(attachment => ({
                messageId: inserted.id,
                contentType: attachment.contentType,
                // Same authenticated Twilio media URLs used by live inbound SMS.
                url: `https://api.twilio.com${attachment.uri.replace(/\.json$/, "")}`,
              })));
            }
            const isLatest = timestamp >= conversation.lastMessageAt;
            await tx.update(conversations).set({
              unreadCount: sql`${conversations.unreadCount} + 1`,
              updatedAt: new Date(),
              ...(isLatest ? {
                lastMessageAt: timestamp, lastMessagePreview: message.body || "[Media]",
              } : {}),
            }).where(eq(conversations.id, conversation.id));
            return true;
          });
          if (imported) {
            counts.imported++;
            console.log(`[SMS Recovery] Imported ${message.sid}`);
          } else {
            counts.existing++;
          }
        } catch (error) {
          counts.failed++;
          console.error(`[SMS Recovery] Failed ${message.sid}:`,
            error instanceof Error ? error.message : "Unknown recovery error");
        }
      }
    }
  }
  console.log(`[SMS Recovery] Complete ${JSON.stringify(counts)}`);
}
