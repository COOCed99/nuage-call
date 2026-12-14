import { type Server } from "node:http";

import express, { type Express, type Request, Response, NextFunction } from "express";
import session from "express-session";
import ConnectPgSimple from "connect-pg-simple";
import { Pool } from "@neondatabase/serverless";
import { registerRoutes } from "./routes";
import passport from "./passport-config";
import { embedBearerAuth } from "./embed-auth";

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export const app = express();

// Trust proxy (required for secure cookies behind reverse proxy)
if (process.env.NODE_ENV === 'production') {
  app.set('trust proxy', 1);
}

// Session configuration
const PgSession = ConnectPgSimple(session);
const sessionPool = new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 10000,
  idleTimeoutMillis: 30000,
});
sessionPool.on("error", (error) => {
  console.error("[Session Database] Idle connection failed:", error.message);
});

// Require SESSION_SECRET in production
if (process.env.NODE_ENV === 'production' && !process.env.SESSION_SECRET) {
  throw new Error('SESSION_SECRET environment variable must be set in production');
}

app.use(
  session({
    store: new PgSession({
      pool: sessionPool,
      // Must match the `sessions` table in shared/schema.ts (connect-pg-simple
      // defaults to "session", which drizzle never creates on a fresh database).
      tableName: 'sessions',
      createTableIfMissing: false, // Table already created via migration
      pruneSessionInterval: 60 * 15, // Cleanup every 15 minutes
    }),
    secret: process.env.SESSION_SECRET || 'dev-secret-change-in-production-' + Math.random(),
    resave: false,
    saveUninitialized: false,
    cookie: {
      maxAge: 30 * 24 * 60 * 60 * 1000, // 30 days
      httpOnly: true,
      secure: process.env.NODE_ENV === 'production',
      sameSite: 'lax',
    },
  })
);

// Initialize Passport
app.use(passport.initialize());
app.use(passport.session());
// Bearer tokens for pages embedded in HubSpot (no third-party cookies there)
app.use(embedBearerAuth);

// Nuage Call pages that HubSpot embeds (calling widget, CRM card modals) must be
// frameable by HubSpot only. Everything else keeps the browser default.
app.use((req, res, next) => {
  if (req.path.startsWith('/hubspot/')) {
    res.setHeader(
      'Content-Security-Policy',
      "frame-ancestors 'self' https://*.hubspot.com https://*.hubspotqa.com",
    );
  }
  next();
});

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}
app.use(express.json({
  limit: '10mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ 
  extended: false,
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

export default async function runApp(
  setup: (app: Express, server: Server) => Promise<void>,
) {
  const server = await registerRoutes(app);

  // importantly run the final setup after setting up all the other routes so
  // the catch-all route doesn't interfere with the other routes
  await setup(app, server);

  // Error handler - registered last to catch all errors from all routes
  app.use((err: any, req: Request, res: Response, next: NextFunction) => {
    // If headers already sent, delegate to default Express handler
    if (res.headersSent) {
      return next(err);
    }

    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    // Log error for debugging
    console.error(`Error on ${req.method} ${req.originalUrl}:`, err.stack || err);

    // Send JSON error for API routes, generic message for non-API routes
    if (req.originalUrl.startsWith('/api')) {
      res.status(status).json({ message });
    } else {
      // Don't leak error details to end-users on non-API routes
      const publicMessage = status >= 500 ? "Internal Server Error" : "An error occurred";
      res.type('text/plain').status(status).send(publicMessage);
    }
  });

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
  });
}
