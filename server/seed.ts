import { db } from "./db";
import { 
  portals, 
  users, 
  portalUsers, 
  numberAssignments,
  usageLogs,
  billingConfig 
} from "@shared/schema";

async function seed() {
  console.log("🌱 Seeding database...");

  try {
    // Create portals
    console.log("Creating portals...");
    const [portalGlobex, portalAcme] = await db
      .insert(portals)
      .values([
        {
          name: "Globex",
          hubspotPortalId: "1000001",
          clientId: "globex_client_123",
          clientSecret: "REPLACE_WITH_YOUR_OWN_VALUE",
          status: "connected",
        },
        {
          name: "Acme",
          hubspotPortalId: "1000002",
          clientId: "acme_client_456",
          clientSecret: "REPLACE_WITH_YOUR_OWN_VALUE",
          status: "connected",
        },
      ])
      .returning();

    console.log(`✓ Created ${2} portals`);

    // Create users
    console.log("Creating users...");
    const [userJane, userJohn, userAlice] = await db
      .insert(users)
      .values([
        {
          name: "Jane Doe",
          email: "jane@example.com",
          role: "admin",
        },
        {
          name: "John Smith",
          email: "john@example.com",
          role: "agent",
        },
        {
          name: "Alice Johnson",
          email: "alice@example.com",
          role: "agent",
        },
      ])
      .returning();

    console.log(`✓ Created ${3} users`);

    // Create portal user mappings
    console.log("Creating portal user mappings...");
    await db.insert(portalUsers).values([
      {
        portalId: portalGlobex.id,
        internalUserId: userJane.id,
        hubspotOwnerId: "HS_JANE_A",
      },
      {
        portalId: portalAcme.id,
        internalUserId: userJane.id,
        hubspotOwnerId: "HS_JANE_B",
      },
      {
        portalId: portalGlobex.id,
        internalUserId: userJohn.id,
        hubspotOwnerId: "HS_JOHN_A",
      },
      {
        portalId: portalAcme.id,
        internalUserId: userJohn.id,
        hubspotOwnerId: "HS_JOHN_B",
      },
    ]);

    console.log(`✓ Created ${4} portal user mappings`);

    // Create number assignments
    console.log("Creating number assignments...");
    await db.insert(numberAssignments).values([
      {
        phoneNumber: "+15550001111",
        userId: userJane.id,
        brand: "Globex",
        isTeamNumber: false,
      },
      {
        phoneNumber: "+15550002222",
        userId: userJohn.id,
        brand: "Acme",
        isTeamNumber: false,
      },
      {
        phoneNumber: "+15550003333",
        brand: "Globex",
        isTeamNumber: true,
      },
    ]);

    console.log(`✓ Created ${3} number assignments`);

    // Create some usage logs for demonstration
    console.log("Creating usage logs...");
    await db.insert(usageLogs).values([
      {
        portalId: portalGlobex.id,
        eventType: "VOICE_IN",
        twilioSid: "CA123456789",
        durationSeconds: 120,
        twilioCost: "0.026",
        billableUsageCost: "0.04",
        timestamp: new Date(Date.now() - 86400000), // 1 day ago
      },
      {
        portalId: portalAcme.id,
        eventType: "SMS_OUT",
        twilioSid: "SM987654321",
        segments: 1,
        twilioCost: "0.0075",
        billableUsageCost: "0.01",
        timestamp: new Date(Date.now() - 43200000), // 12 hours ago
      },
      {
        portalId: portalGlobex.id,
        eventType: "VOICE_OUT",
        twilioSid: "CA111222333",
        durationSeconds: 300,
        twilioCost: "0.065",
        billableUsageCost: "0.10",
        timestamp: new Date(Date.now() - 7200000), // 2 hours ago
      },
    ]);

    console.log(`✓ Created ${3} usage logs`);

    // Create billing config (singleton)
    console.log("Creating billing config...");
    await db.insert(billingConfig).values({
      licenseFee: "500.00",
      voiceRate: "0.05",
      smsRate: "0.02",
      billingMode: "custom",
    });

    console.log(`✓ Created billing config`);

    console.log("✅ Database seeding completed successfully!");
  } catch (error) {
    console.error("❌ Error seeding database:", error);
    throw error;
  }
}

seed()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
