import { Pool, neonConfig } from '@neondatabase/serverless';
import { drizzle } from 'drizzle-orm/neon-serverless';
import ws from "ws";
import * as schema from "@shared/schema";

neonConfig.webSocketConstructor = ws;

if (!process.env.DATABASE_URL) {
  throw new Error(
    "DATABASE_URL must be set. Did you forget to provision a database?",
  );
}

export const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
});
// An idle client's error is emitted on the pool rather than a query promise.
// Without a listener, a transient database disconnect can terminate Node.
pool.on("error", (error) => {
  console.error("[Database] Idle connection failed:", error.message);
});
export const db = drizzle({ client: pool, schema });
