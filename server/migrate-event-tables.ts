import { db } from "./db";
import { sql } from "drizzle-orm";

/**
 * Migration to add and backfill organizationId columns on event tables
 * Run this script manually: npx tsx server/migrate-event-tables.ts
 */

async function migrateEventTables() {
  console.log("Starting event tables migration...");
  
  try {
    await db.transaction(async (tx) => {
      console.log("1. Adding organizationId columns (nullable) to event tables...");
      
      // Add columns as nullable first to allow backfill
      await tx.execute(sql`
        ALTER TABLE call_events 
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id);
      `);
      
      await tx.execute(sql`
        ALTER TABLE sms_events 
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id);
      `);
      
      await tx.execute(sql`
        ALTER TABLE usage_logs 
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id);
      `);
      
      await tx.execute(sql`
        ALTER TABLE failed_events 
        ADD COLUMN IF NOT EXISTS organization_id UUID REFERENCES organizations(id);
      `);
      
      console.log("2. Backfilling organizationId from portals...");
      
      // Backfill call_events
      await tx.execute(sql`
        UPDATE call_events ce
        SET organization_id = p.organization_id
        FROM portals p
        WHERE ce.portal_id = p.id
        AND ce.organization_id IS NULL;
      `);
      
      // Backfill sms_events
      await tx.execute(sql`
        UPDATE sms_events se
        SET organization_id = p.organization_id
        FROM portals p
        WHERE se.portal_id = p.id
        AND se.organization_id IS NULL;
      `);
      
      // Backfill usage_logs
      await tx.execute(sql`
        UPDATE usage_logs ul
        SET organization_id = p.organization_id
        FROM portals p
        WHERE ul.portal_id = p.id
        AND ul.organization_id IS NULL;
      `);
      
      // Backfill failed_events
      await tx.execute(sql`
        UPDATE failed_events fe
        SET organization_id = p.organization_id
        FROM portals p
        WHERE fe.portal_id = p.id
        AND fe.organization_id IS NULL;
      `);
      
      console.log("3. Making organizationId NOT NULL...");
      
      // Make columns NOT NULL after backfill
      await tx.execute(sql`
        ALTER TABLE call_events 
        ALTER COLUMN organization_id SET NOT NULL;
      `);
      
      await tx.execute(sql`
        ALTER TABLE sms_events 
        ALTER COLUMN organization_id SET NOT NULL;
      `);
      
      await tx.execute(sql`
        ALTER TABLE usage_logs 
        ALTER COLUMN organization_id SET NOT NULL;
      `);
      
      await tx.execute(sql`
        ALTER TABLE failed_events 
        ALTER COLUMN organization_id SET NOT NULL;
      `);
      
      console.log("✅ Event tables migration completed successfully!");
    });
  } catch (error) {
    console.error("❌ Migration failed:", error);
    throw error;
  } finally {
    process.exit(0);
  }
}

migrateEventTables();
