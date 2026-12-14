import { Router, type Request } from "express";
import { requireRole } from "./rbac";
import {
  adminBillingOverview,
  applyWallet,
  billingSummary,
  changePlan,
  chargeSavedCard,
  createFundsCheckout,
  createPortalSession,
  createSubscriptionCheckout,
  ensureBillingRow,
  getBilling,
  handleStripeEvent,
  isPlanId,
  ownerEmail,
  stripeConfigured,
  syncSeats,
  updateTopupSettings,
  verifyStripeSignature,
} from "./billing-service";
import { db } from "./db";
import { orgBilling } from "@shared/schema";
import { eq } from "drizzle-orm";

export const billingRouter = Router();
export const stripeWebhookRouter = Router();

function returnBase(req: Request): string {
  return (process.env.BASE_URL || `${req.protocol}://${req.get("host")}`).replace(/\/$/, "");
}

function sendError(res: any, err: any, fallback: string) {
  const status = typeof err?.status === "number" && err.status >= 400 && err.status < 600 ? err.status : 500;
  console.error(`[Billing] ${fallback}:`, err?.message);
  res.status(status === 404 ? 502 : status).json({ error: err?.message || fallback });
}

// Current org's plan, usage and balance (any member can see it).
billingRouter.get("/", requireRole("platform_admin", "admin", "salesperson"), async (req, res) => {
  try {
    const orgId = req.orgContext!.organizationId;
    await syncSeats(orgId).catch((e) => console.error("[Billing] Seat sync failed:", e?.message));
    res.json(await billingSummary(orgId));
  } catch (err) {
    sendError(res, err, "Failed to load billing");
  }
});

// Start (or restart) a subscription in Stripe Checkout.
billingRouter.post("/checkout", requireRole("platform_admin", "admin"), async (req, res) => {
  try {
    const { plan, interval } = req.body || {};
    if (!isPlanId(plan) || (interval !== "month" && interval !== "year")) {
      return res.status(400).json({ error: "Choose a plan and billing interval" });
    }
    const orgId = req.orgContext!.organizationId;
    const b = await getBilling(orgId);
    if (b && (b.status === "active" || b.status === "past_due") && b.stripeSubscriptionId) {
      return res.status(400).json({ error: "This account already has a plan. Change it from the Plan & billing page." });
    }
    const url = await createSubscriptionCheckout({
      orgId, plan, interval, returnBase: returnBase(req), email: await ownerEmail(orgId),
    });
    res.json({ url });
  } catch (err) {
    sendError(res, err, "Failed to start checkout");
  }
});

billingRouter.post("/change-plan", requireRole("platform_admin", "admin"), async (req, res) => {
  try {
    const { plan, interval } = req.body || {};
    if (!isPlanId(plan) || (interval !== "month" && interval !== "year")) {
      return res.status(400).json({ error: "Choose a plan and billing interval" });
    }
    await changePlan(req.orgContext!.organizationId, plan, interval);
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, "Failed to change plan");
  }
});

// Add funds by hand: uses the saved card, or Stripe Checkout when there isn't one.
billingRouter.post("/add-funds", requireRole("platform_admin", "admin"), async (req, res) => {
  try {
    const amountCents = Math.round(Number(req.body?.amountCents));
    if (!Number.isInteger(amountCents) || amountCents < 1000 || amountCents > 100000) {
      return res.status(400).json({ error: "Amount must be between $10 and $1,000" });
    }
    const orgId = req.orgContext!.organizationId;
    const b = await ensureBillingRow(orgId);
    if (b.stripePaymentMethodId && req.body?.useSavedCard !== false) {
      const result = await chargeSavedCard(orgId, amountCents);
      if (result.ok) return res.json({ ok: true });
      // Fall back to Checkout so the customer can use another card.
    }
    const url = await createFundsCheckout({ orgId, amountCents, returnBase: returnBase(req) });
    res.json({ url });
  } catch (err) {
    sendError(res, err, "Failed to add funds");
  }
});

billingRouter.patch("/topup-settings", requireRole("platform_admin", "admin"), async (req, res) => {
  try {
    await updateTopupSettings(req.orgContext!.organizationId, req.body || {});
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, "Failed to save top-up settings");
  }
});

// Stripe's customer portal: cards, invoices, cancellation.
billingRouter.post("/portal", requireRole("platform_admin", "admin"), async (req, res) => {
  try {
    const url = await createPortalSession(req.orgContext!.organizationId, `${returnBase(req)}/subscription`);
    res.json({ url });
  } catch (err) {
    sendError(res, err, "Failed to open billing portal");
  }
});

// ----------------------------------------------------------- Platform admin --
function requirePlatformAdmin(req: Request, res: any, next: any) {
  if (req.orgContext?.role !== "platform_admin") return res.status(403).json({ error: "Platform admin only" });
  next();
}

billingRouter.get("/admin/overview", requireRole("platform_admin"), requirePlatformAdmin, async (_req, res) => {
  try {
    res.json({ stripeConfigured: stripeConfigured(), orgs: await adminBillingOverview() });
  } catch (err) {
    sendError(res, err, "Failed to load billing overview");
  }
});

// Credit (positive) or charge (negative) an org's usage balance.
billingRouter.post("/admin/:orgId/credit", requireRole("platform_admin"), requirePlatformAdmin, async (req, res) => {
  try {
    const amountCents = Math.round(Number(req.body?.amountCents));
    const note = String(req.body?.note || "").slice(0, 200);
    if (!Number.isInteger(amountCents) || amountCents === 0 || Math.abs(amountCents) > 1000000) {
      return res.status(400).json({ error: "Enter a non-zero amount" });
    }
    await ensureBillingRow(req.params.orgId);
    const balance = await applyWallet(req.params.orgId, amountCents, amountCents > 0 ? "credit" : "adjustment", note || "Adjustment by Nuage Concepts");
    res.json({ ok: true, balanceCents: balance });
  } catch (err) {
    sendError(res, err, "Failed to adjust balance");
  }
});

// Put an org on self-serve billing, or exempt it (managed customers).
billingRouter.post("/admin/:orgId/mode", requireRole("platform_admin"), requirePlatformAdmin, async (req, res) => {
  try {
    const mode = req.body?.mode;
    const orgId = req.params.orgId;
    if (mode === "exempt") {
      await ensureBillingRow(orgId, "exempt");
      await db.update(orgBilling).set({ status: "exempt", updatedAt: new Date() }).where(eq(orgBilling.organizationId, orgId));
    } else if (mode === "billed") {
      const b = await ensureBillingRow(orgId);
      if (b.status === "exempt") {
        await db.update(orgBilling).set({ status: b.stripeSubscriptionId ? "active" : "incomplete", updatedAt: new Date() })
          .where(eq(orgBilling.organizationId, orgId));
      }
    } else if (mode === "unmetered") {
      await db.delete(orgBilling).where(eq(orgBilling.organizationId, orgId));
    } else {
      return res.status(400).json({ error: "mode must be billed, exempt or unmetered" });
    }
    res.json({ ok: true });
  } catch (err) {
    sendError(res, err, "Failed to change billing mode");
  }
});

// ------------------------------------------------------------- Stripe hook --
stripeWebhookRouter.post("/", async (req, res) => {
  const secret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!secret) return res.status(503).send("Stripe webhook secret not configured");
  const raw = (req as any).rawBody as Buffer | undefined;
  if (!raw || !verifyStripeSignature(raw, req.get("stripe-signature"), secret)) {
    return res.status(400).send("Invalid signature");
  }
  const event = req.body;
  try {
    await handleStripeEvent(event);
    res.json({ received: true });
  } catch (err: any) {
    console.error(`[Billing] Webhook ${event?.type} failed:`, err?.message);
    // 500 makes Stripe retry later.
    res.status(500).send("Webhook handling failed");
  }
});
