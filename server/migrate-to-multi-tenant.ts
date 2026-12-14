/**
 * One-time migration script to backfill existing data into multi-tenant structure
 * Run this script after adding the new auth/org tables
 */
import { db } from "./db";
import { 
  organizations, 
  authUsers, 
  organizationMemberships, 
  portals, 
  users,
  portalUsers,
  numberAssignments,
  routingRules,
  ivrFlows
} from "@shared/schema";
import { eq, isNull, and } from "drizzle-orm";

async function migrateToMultiTenant() {
  console.log("Starting multi-tenant migration...");

  try {
    await db.transaction(async (tx) => {
      // Step 1: Create default organization
      console.log("1. Creating default organization...");
      const [defaultOrg] = await tx
        .insert(organizations)
        .values({
          name: "Default Organization",
          slug: "default",
        })
        .onConflictDoNothing()
        .returning();

      if (!defaultOrg) {
        // Organization already exists, fetch it
        const [existingOrg] = await tx
          .select()
          .from(organizations)
          .where(eq(organizations.slug, "default"));
        
        if (!existingOrg) {
          throw new Error("Failed to create or find default organization");
        }
        console.log("Default organization already exists");
      } else {
        console.log(`Created organization: ${defaultOrg.name} (${defaultOrg.id})`);
      }

      const orgId = defaultOrg?.id || (await tx.select().from(organizations).where(eq(organizations.slug, "default")))[0].id;

      // Step 2: Migrate existing users to auth_users and create memberships
      console.log("2. Migrating users to auth_users and creating memberships...");
      const existingUsers = await tx.select().from(users);
      
      const userMembershipMap = new Map<string, string>(); // old user id -> membership id

      for (const user of existingUsers) {
        // Create auth_user (using legacy_ prefix for ID since real auth will come from Replit)
        const authUserId = `legacy_${user.id}`;
        const nameParts = user.name.split(" ");
        
        await tx
          .insert(authUsers)
          .values({
            id: authUserId,
            email: user.email,
            firstName: nameParts[0] || "",
            lastName: nameParts.slice(1).join(" ") || "",
          })
          .onConflictDoNothing();

        // Create or get existing membership with admin role for all migrated users
        let membership;
        const existing = await tx
          .select()
          .from(organizationMemberships)
          .where(and(
            eq(organizationMemberships.authUserId, authUserId),
            eq(organizationMemberships.organizationId, orgId)
          ))
          .limit(1);
        
        if (existing.length > 0) {
          membership = existing[0];
          console.log(`  - Found existing membership for ${user.email}`);
        } else {
          [membership] = await tx
            .insert(organizationMemberships)
            .values({
              organizationId: orgId,
              authUserId: authUserId,
              role: "admin", // All existing users get admin role
            })
            .returning();
          console.log(`  - Created new membership for ${user.email}`);
        }

        if (membership) {
          userMembershipMap.set(user.id, membership.id);
          console.log(`  - Migrated user: ${user.email} -> membership ${membership.id}`);
        }
      }

      // Step 3: Update portals with organization_id
      console.log("3. Updating portals with organization_id...");
      const portalUpdateResult = await tx
        .update(portals)
        .set({ organizationId: orgId })
        .where(isNull(portals.organizationId));
      console.log(`  - Updated ${portalUpdateResult.rowCount} portals`);

      // Step 4: Update portal_users with membership_id
      console.log("4. Updating portal_users with membership_id...");
      const portalUsersToUpdate = await tx
        .select()
        .from(portalUsers)
        .where(isNull(portalUsers.membershipId));

      let portalUsersUpdated = 0;
      for (const portalUser of portalUsersToUpdate) {
        if (portalUser.internalUserId) {
          const membershipId = userMembershipMap.get(portalUser.internalUserId);
          if (membershipId) {
            await tx
              .update(portalUsers)
              .set({ membershipId })
              .where(eq(portalUsers.id, portalUser.id));
            portalUsersUpdated++;
          }
        }
      }
      console.log(`  - Updated ${portalUsersUpdated} portal_users`);

      // Step 5: Update number_assignments with organization_id
      console.log("5. Updating number_assignments...");
      const numbersUpdateResult = await tx
        .update(numberAssignments)
        .set({ organizationId: orgId })
        .where(isNull(numberAssignments.organizationId));
      console.log(`  - Updated ${numbersUpdateResult.rowCount} number_assignments`);

      // Step 6: Update routing_rules with organization_id
      console.log("6. Updating routing_rules with organization_id...");
      const routingRulesUpdateResult = await tx
        .update(routingRules)
        .set({ organizationId: orgId })
        .where(isNull(routingRules.organizationId));
      console.log(`  - Updated ${routingRulesUpdateResult.rowCount} routing_rules`);

      // Step 7: Update ivr_flows with organization_id
      console.log("7. Updating ivr_flows with organization_id...");
      const ivrFlowsUpdateResult = await tx
        .update(ivrFlows)
        .set({ organizationId: orgId })
        .where(isNull(ivrFlows.organizationId));
      console.log(`  - Updated ${ivrFlowsUpdateResult.rowCount} ivr_flows`);

      console.log("\n✅ Migration completed successfully!");
      console.log(`\nSummary:`);
      console.log(`- Organization: ${orgId}`);
      console.log(`- Migrated users: ${existingUsers.length}`);
      console.log(`- Portals updated: ${portalUpdateResult.rowCount}`);
      console.log(`- Portal users updated: ${portalUsersUpdated}`);
      console.log(`- Number assignments updated: ${numbersUpdateResult.rowCount}`);
      console.log(`- Routing rules updated: ${routingRulesUpdateResult.rowCount}`);
      console.log(`- IVR flows updated: ${ivrFlowsUpdateResult.rowCount}`);
    });

    console.log("\n✅ All data successfully migrated to multi-tenant structure!");
  } catch (error) {
    console.error("❌ Migration failed:", error);
    throw error;
  }
}

export { migrateToMultiTenant };

// Run migration if called directly
migrateToMultiTenant()
  .then(() => {
    console.log("\n✅ Migration script completed");
    process.exit(0);
  })
  .catch((error) => {
    console.error("\n❌ Migration script failed:", error);
    process.exit(1);
  });
