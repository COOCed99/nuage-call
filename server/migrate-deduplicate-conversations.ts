import { db } from "./db";
import { sql } from "drizzle-orm";
import { messages, conversations } from "@shared/schema";
import { eq } from "drizzle-orm";

/**
 * One-time migration to merge duplicate conversation rows and prepare for
 * the unique index on (organization_id, phone_number, our_number).
 *
 * Run: npx tsx server/migrate-deduplicate-conversations.ts
 *
 * Safe to re-run — it is idempotent. The same logic lives as pure SQL in
 * migrations/0001_conversation_unique_indexes.sql for new deployments.
 *
 * Steps:
 *  1.   Merge duplicate rows for the same (org, phone, our_number) — non-null ourNumber
 *  1.5  Merge null-ourNumber rows into matching non-null rows when unambiguous
 *  2.   Merge duplicate rows for the same (org, phone) — null ourNumber
 *  3.   Create the two partial unique indexes (IF NOT EXISTS)
 */

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

interface DupNonNullRow {
  organization_id: string;
  phone_number: string;
  our_number: string;
  ids: string[];
}

interface NullWithNonNullRow {
  null_id: string;
  organization_id: string;
  phone_number: string;
  best_non_null_id: string | null;
}

interface DupNullRow {
  organization_id: string;
  phone_number: string;
  ids: string[];
}

interface CountRow {
  cnt: string;
}

async function refreshWinner(tx: Tx, winnerId: string): Promise<void> {
  await tx.execute(sql`
    UPDATE conversations c
    SET
      last_message_at = COALESCE(
        (SELECT MAX(timestamp) FROM messages m WHERE m.conversation_id = c.id),
        c.last_message_at
      ),
      last_message_preview = COALESCE(
        (SELECT body FROM messages m
         WHERE m.conversation_id = c.id
         ORDER BY m.timestamp DESC
         LIMIT 1),
        c.last_message_preview
      ),
      unread_count = (
        SELECT COUNT(*) FROM messages m
        WHERE m.conversation_id = c.id
          AND m.direction = 'inbound'
          AND m.status != 'read'
      ),
      updated_at = NOW()
    WHERE c.id = ${winnerId}
  `);
}

async function moveMessages(tx: Tx, fromId: string, toId: string): Promise<number> {
  const result = await tx
    .update(messages)
    .set({
      conversationId: toId,
      organizationId: sql`(SELECT organization_id FROM conversations WHERE id = ${toId})`,
    })
    .where(eq(messages.conversationId, fromId));
  return (result as unknown as { rowCount: number | null }).rowCount ?? 0;
}

async function deleteConversation(tx: Tx, id: string): Promise<void> {
  await tx.delete(conversations).where(eq(conversations.id, id));
}

async function deduplicateConversations(): Promise<void> {
  console.log("=== Conversation deduplication migration ===\n");

  // ------------------------------------------------------------------
  // Step 1: Deduplicate rows where our_number IS NOT NULL
  // ------------------------------------------------------------------
  console.log("Step 1: Finding duplicate (org, phone, our_number) groups...");

  const dupsNonNull = await db.execute(sql`
    SELECT
      organization_id,
      phone_number,
      our_number,
      array_agg(id ORDER BY last_message_at DESC) AS ids
    FROM conversations
    WHERE our_number IS NOT NULL
    GROUP BY organization_id, phone_number, our_number
    HAVING COUNT(*) > 1
  `);

  const nonNullRows = dupsNonNull.rows as unknown as DupNonNullRow[];
  console.log(`  Found ${nonNullRows.length} duplicate group(s) with non-null our_number.`);

  for (const row of nonNullRows) {
    const [winnerId, ...loserIds] = row.ids;
    console.log(`  Merging group (org=${row.organization_id}, phone=${row.phone_number}, our=${row.our_number})`);

    await db.transaction(async (tx) => {
      for (const loserId of loserIds) {
        const moved = await moveMessages(tx, loserId, winnerId);
        console.log(`    Moved ${moved} messages from ${loserId} to ${winnerId}`);
        await deleteConversation(tx, loserId);
      }
      await refreshWinner(tx, winnerId);
    });
  }

  // ------------------------------------------------------------------
  // Step 1.5: Merge null-ourNumber conversations into the best-matching
  //           non-null conversation (most-recent last_message_at) whenever
  //           ANY non-null conversation exists for the same (org, phone).
  // ------------------------------------------------------------------
  console.log("\nStep 1.5: Merging null-ourNumber rows into matching non-null conversations...");

  const nullWithNonNull = await db.execute(sql`
    SELECT
      n.id                AS null_id,
      n.organization_id,
      n.phone_number,
      (
        SELECT id
        FROM conversations nn
        WHERE nn.organization_id = n.organization_id
          AND nn.phone_number     = n.phone_number
          AND nn.our_number IS NOT NULL
        ORDER BY last_message_at DESC
        LIMIT 1
      )                   AS best_non_null_id
    FROM conversations n
    WHERE n.our_number IS NULL
  `);

  const nullRows = nullWithNonNull.rows as unknown as NullWithNonNullRow[];
  let mergedNullCount = 0;

  for (const row of nullRows) {
    if (!row.best_non_null_id) continue;

    const { null_id: nullId, best_non_null_id: winnerId } = row;
    console.log(`  Merging null conv ${nullId} → non-null conv ${winnerId} (org=${row.organization_id}, phone=${row.phone_number})`);

    await db.transaction(async (tx) => {
      const moved = await moveMessages(tx, nullId, winnerId);
      console.log(`    Moved ${moved} messages from null conv ${nullId} to ${winnerId}`);
      await deleteConversation(tx, nullId);
      await refreshWinner(tx, winnerId);
    });
    mergedNullCount++;
  }
  console.log(`  Merged ${mergedNullCount} null-ourNumber conversation(s) into matching non-null thread(s).`);

  // ------------------------------------------------------------------
  // Step 2: Deduplicate remaining null-ourNumber rows
  // ------------------------------------------------------------------
  console.log("\nStep 2: Finding remaining duplicate (org, phone) groups with null our_number...");

  const dupsNull = await db.execute(sql`
    SELECT
      organization_id,
      phone_number,
      array_agg(id ORDER BY last_message_at DESC) AS ids
    FROM conversations
    WHERE our_number IS NULL
    GROUP BY organization_id, phone_number
    HAVING COUNT(*) > 1
  `);

  const dupNullRows = dupsNull.rows as unknown as DupNullRow[];
  console.log(`  Found ${dupNullRows.length} duplicate group(s) with null our_number.`);

  for (const row of dupNullRows) {
    const [winnerId, ...loserIds] = row.ids;
    console.log(`  Merging null-ourNumber group (org=${row.organization_id}, phone=${row.phone_number})`);

    await db.transaction(async (tx) => {
      for (const loserId of loserIds) {
        const moved = await moveMessages(tx, loserId, winnerId);
        console.log(`    Moved ${moved} messages from ${loserId} to ${winnerId}`);
        await deleteConversation(tx, loserId);
      }
      await refreshWinner(tx, winnerId);
    });
  }

  // ------------------------------------------------------------------
  // Step 3: Create the partial unique indexes (idempotent via IF NOT EXISTS).
  // These mirror the uniqueIndex declarations in shared/schema.ts and the
  // SQL in migrations/0001_conversation_unique_indexes.sql.
  // ------------------------------------------------------------------
  console.log("\nStep 3: Creating unique indexes on conversations...");

  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS conversations_unique_org_phone_our_number_idx
    ON conversations (organization_id, phone_number, our_number)
    WHERE our_number IS NOT NULL
  `);
  console.log("  ✓ Unique index on (org, phone, our_number) WHERE our_number IS NOT NULL");

  await db.execute(sql`
    CREATE UNIQUE INDEX IF NOT EXISTS conversations_unique_org_phone_null_our_number_idx
    ON conversations (organization_id, phone_number)
    WHERE our_number IS NULL
  `);
  console.log("  ✓ Unique index on (org, phone) WHERE our_number IS NULL");

  const totals = await db.execute(sql`SELECT COUNT(*) AS cnt FROM conversations`);
  const total = (totals.rows as unknown as CountRow[])[0].cnt;
  console.log(`\n=== Done. Total conversations remaining: ${total} ===`);
}

deduplicateConversations()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error("Migration failed:", err);
    process.exit(1);
  });
