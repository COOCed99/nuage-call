/**
 * Self-serve billing: plans, pooled monthly allowances, the usage balance
 * (wallet), Stripe Checkout / top-ups / webhooks, and usage enforcement.
 *
 * Only orgs with an org_billing row are billed. Orgs without one (existing
 * managed customers) are unmetered. Nothing is ever blocked while Stripe is
 * not configured, so a missing key can't cut off calling.
 *
 * Stripe is called over its REST API with fetch (no SDK dependency).
 */
import crypto from "crypto";
import { db } from "./db";
import { and, desc, eq, inArray, ne, sql } from "drizzle-orm";
import {
  orgBilling,
  orgUsagePeriods,
  walletTransactions,
  organizations,
  organizationMemberships,
  authUsers,
  type OrgBilling,
} from "@shared/schema";

// ------------------------------------------------------------------ Plans --
export type PlanId = "starter" | "pro";
export type BillingInterval = "month" | "year";

export const PLANS: Record<PlanId, {
  name: string; minutesPerSeat: number; textsPerSeat: number; monthCents: number; yearCents: number;
}> = {
  starter: { name: "Starter", minutesPerSeat: 1000, textsPerSeat: 250, monthCents: 2900, yearCents: 28800 },
  pro: { name: "Pro", minutesPerSeat: 2500, textsPerSeat: 1000, monthCents: 4900, yearCents: 46800 },
};

/** Price per minute or text beyond the plan, in cents. */
export const OVERAGE_CENTS = 2;
/** Usage balance added at signup. */
export const DEPOSIT_CENTS = 5000;
/** Incoming calls keep ringing until the balance falls below this. */
export const INBOUND_FLOOR_CENTS = -500;

const BILLED_STATUSES = ["active", "past_due"];

export function isPlanId(v: unknown): v is PlanId {
  return v === "starter" || v === "pro";
}

export function currentPeriod(d = new Date()): string {
  return d.toISOString().slice(0, 7);
}

export function allowanceFor(b: Pick<OrgBilling, "plan" | "seats">) {
  const plan = PLANS[(b.plan as PlanId)] || PLANS.starter;
  const seats = Math.max(1, b.seats || 1);
  return { minutes: plan.minutesPerSeat * seats, texts: plan.textsPerSeat * seats };
}

// ----------------------------------------------------------------- Tables --
/** Creates the billing tables if they don't exist (runs at startup). */
export async function ensureBillingTables(): Promise<void> {
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS org_billing (
      organization_id uuid PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
      plan text NOT NULL DEFAULT 'starter',
      interval text NOT NULL DEFAULT 'month',
      status text NOT NULL DEFAULT 'incomplete',
      seats integer NOT NULL DEFAULT 1,
      stripe_customer_id text,
      stripe_subscription_id text,
      stripe_subscription_item_id text,
      stripe_payment_method_id text,
      balance_cents integer NOT NULL DEFAULT 0,
      auto_topup_enabled boolean NOT NULL DEFAULT true,
      topup_threshold_cents integer NOT NULL DEFAULT 1000,
      topup_amount_cents integer NOT NULL DEFAULT 5000,
      last_topup_attempt_at timestamp,
      last_topup_error text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS org_usage_periods (
      organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      period text NOT NULL,
      minutes integer NOT NULL DEFAULT 0,
      texts integer NOT NULL DEFAULT 0,
      overage_cents integer NOT NULL DEFAULT 0,
      updated_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT org_usage_periods_organization_id_period_unique UNIQUE (organization_id, period)
    )`);
  await db.execute(sql`
    CREATE TABLE IF NOT EXISTS wallet_transactions (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      organization_id uuid NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
      kind text NOT NULL,
      amount_cents integer NOT NULL,
      balance_after_cents integer NOT NULL,
      description text,
      stripe_ref text,
      created_at timestamp NOT NULL DEFAULT now()
    )`);
  await db.execute(sql`CREATE INDEX IF NOT EXISTS wallet_transactions_org_idx ON wallet_transactions (organization_id, created_at)`);
  await db.execute(sql`CREATE UNIQUE INDEX IF NOT EXISTS wallet_transactions_stripe_ref_idx ON wallet_transactions (stripe_ref)`);
}

// ---------------------------------------------------------------- Records --
export async function getBilling(orgId: string): Promise<OrgBilling | undefined> {
  const [row] = await db.select().from(orgBilling).where(eq(orgBilling.organizationId, orgId)).limit(1);
  return row;
}

/** Puts an org on self-serve billing (no-op if it already has a row). */
export async function ensureBillingRow(orgId: string, status = "incomplete"): Promise<OrgBilling> {
  await db.insert(orgBilling).values({ organizationId: orgId, status }).onConflictDoNothing();
  return (await getBilling(orgId))!;
}

async function updateBilling(orgId: string, patch: Partial<OrgBilling>) {
  await db.update(orgBilling).set({ ...patch, updatedAt: new Date() }).where(eq(orgBilling.organizationId, orgId));
}

export async function getPeriodUsage(orgId: string, period = currentPeriod()) {
  const [row] = await db.select().from(orgUsagePeriods)
    .where(and(eq(orgUsagePeriods.organizationId, orgId), eq(orgUsagePeriods.period, period))).limit(1);
  return { minutes: row?.minutes ?? 0, texts: row?.texts ?? 0, overageCents: row?.overageCents ?? 0 };
}

/**
 * Adds to (or spends from) the usage balance and records it in the ledger.
 * With a stripeRef the change is applied at most once; returns null if that
 * reference was already applied.
 */
export async function applyWallet(
  orgId: string, amountCents: number, kind: string, description: string, stripeRef?: string,
): Promise<number | null> {
  try {
    return await db.transaction(async (tx) => {
      if (stripeRef) {
        const [seen] = await tx.select({ id: walletTransactions.id }).from(walletTransactions)
          .where(eq(walletTransactions.stripeRef, stripeRef)).limit(1);
        if (seen) return null;
      }
      const [row] = await tx.update(orgBilling)
        .set({ balanceCents: sql`${orgBilling.balanceCents} + ${amountCents}`, updatedAt: new Date() })
        .where(eq(orgBilling.organizationId, orgId))
        .returning({ balanceCents: orgBilling.balanceCents });
      if (!row) throw new Error(`No billing record for organization ${orgId}`);
      await tx.insert(walletTransactions).values({
        organizationId: orgId, kind, amountCents, balanceAfterCents: row.balanceCents,
        description, stripeRef: stripeRef || null,
      });
      return row.balanceCents;
    });
  } catch (err: any) {
    // Concurrent duplicate of the same Stripe event.
    if (err?.code === "23505" && stripeRef) return null;
    throw err;
  }
}

// --------------------------------------------------------------- Metering --
/**
 * Counts a usage log against the org's pooled monthly allowance and charges
 * anything beyond it to the usage balance. Called for every usage log.
 */
export async function recordUsage(log: {
  organizationId: string; eventType: string; durationSeconds?: number | null; segments?: number | null; twilioSid?: string;
}): Promise<void> {
  const b = await getBilling(log.organizationId);
  if (!b || b.status === "exempt") return;

  const isVoice = log.eventType.startsWith("VOICE");
  const units = isVoice
    ? Math.ceil(Math.max(0, log.durationSeconds || 0) / 60)
    : Math.max(1, log.segments || 1);
  if (units <= 0) return;

  const period = currentPeriod();
  const result = await db.execute(sql`
    INSERT INTO org_usage_periods (organization_id, period, minutes, texts)
    VALUES (${log.organizationId}, ${period}, ${isVoice ? units : 0}, ${isVoice ? 0 : units})
    ON CONFLICT (organization_id, period) DO UPDATE SET
      minutes = org_usage_periods.minutes + EXCLUDED.minutes,
      texts = org_usage_periods.texts + EXCLUDED.texts,
      updated_at = now()
    RETURNING minutes, texts`);
  const row: any = (result as any).rows?.[0];
  if (!row) return;

  const allowance = allowanceFor(b);
  const used = isVoice ? Number(row.minutes) : Number(row.texts);
  const limit = isVoice ? allowance.minutes : allowance.texts;
  const before = used - units;
  const overUnits = Math.max(0, used - limit) - Math.max(0, before - limit);
  if (overUnits <= 0) return;

  const cents = overUnits * OVERAGE_CENTS;
  await db.update(orgUsagePeriods)
    .set({ overageCents: sql`${orgUsagePeriods.overageCents} + ${cents}` })
    .where(and(eq(orgUsagePeriods.organizationId, log.organizationId), eq(orgUsagePeriods.period, period)));
  const label = isVoice ? `${overUnits} min beyond plan` : `${overUnits} text${overUnits === 1 ? "" : "s"} beyond plan`;
  await applyWallet(log.organizationId, -cents, "overage", label);
  maybeAutoTopup(log.organizationId).catch((e) => console.error("[Billing] Auto top-up failed:", e?.message));
}

// ------------------------------------------------------------ Enforcement --
export type UsageKind = "voice_out" | "sms_out" | "voice_in";
export const OUT_OF_BALANCE_MESSAGE =
  "Your team has used this month's included minutes or texts and the usage balance is empty. An admin can add funds on the Plan & billing page.";
export const NO_PLAN_MESSAGE =
  "This Nuage Call account doesn't have an active plan. An admin can choose one on the Plan & billing page.";

/** Whether the org may place this kind of usage right now. Fails open. */
export async function checkUsageAllowed(orgId: string | null | undefined, kind: UsageKind): Promise<{ allowed: boolean; reason?: string }> {
  if (!orgId || !stripeConfigured()) return { allowed: true };
  try {
    const b = await getBilling(orgId);
    if (!b || b.status === "exempt") return { allowed: true };
    const usage = await getPeriodUsage(orgId);
    const allowance = allowanceFor(b);

    if (kind === "voice_in") {
      if (b.status === "canceled") return { allowed: false, reason: NO_PLAN_MESSAGE };
      if (usage.minutes < allowance.minutes || b.balanceCents > INBOUND_FLOOR_CENTS) return { allowed: true };
      return { allowed: false, reason: OUT_OF_BALANCE_MESSAGE };
    }
    if (!BILLED_STATUSES.includes(b.status)) return { allowed: false, reason: NO_PLAN_MESSAGE };
    const withinPlan = kind === "voice_out" ? usage.minutes < allowance.minutes : usage.texts < allowance.texts;
    if (withinPlan || b.balanceCents > 0) return { allowed: true };
    return { allowed: false, reason: OUT_OF_BALANCE_MESSAGE };
  } catch (err: any) {
    console.error("[Billing] Usage check failed, allowing:", err?.message);
    return { allowed: true };
  }
}

// ----------------------------------------------------------------- Stripe --
export function stripeConfigured(): boolean {
  return !!process.env.STRIPE_SECRET_KEY;
}

export function stripeMode(): "test" | "live" | null {
  const k = process.env.STRIPE_SECRET_KEY;
  if (!k) return null;
  return k.startsWith("sk_live") || k.startsWith("rk_live") ? "live" : "test";
}

function encodeForm(obj: Record<string, any>, prefix = "", out = new URLSearchParams()): URLSearchParams {
  for (const [key, value] of Object.entries(obj)) {
    if (value === undefined || value === null) continue;
    const name = prefix ? `${prefix}[${key}]` : key;
    if (Array.isArray(value)) {
      value.forEach((v, i) => {
        if (v !== null && typeof v === "object") encodeForm(v, `${name}[${i}]`, out);
        else out.append(`${name}[${i}]`, String(v));
      });
    } else if (typeof value === "object") {
      encodeForm(value, name, out);
    } else {
      out.append(name, String(value));
    }
  }
  return out;
}

export class StripeError extends Error {
  constructor(message: string, public status: number, public code?: string) { super(message); }
}

async function stripe<T = any>(method: "GET" | "POST" | "DELETE", path: string, params?: Record<string, any>, idempotencyKey?: string): Promise<T> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new StripeError("Stripe is not configured", 503);
  const body = params ? encodeForm(params).toString() : "";
  const url = `https://api.stripe.com/v1${path}${method === "GET" && body ? `?${body}` : ""}`;
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/x-www-form-urlencoded",
      "Stripe-Version": "2024-06-20",
      ...(idempotencyKey ? { "Idempotency-Key": idempotencyKey } : {}),
    },
    body: method === "GET" ? undefined : body,
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new StripeError(json?.error?.message || `Stripe request failed (${res.status})`, res.status, json?.error?.code);
  }
  return json as T;
}

/** Fixed Stripe product per plan, created on first use. */
async function ensureProduct(plan: PlanId): Promise<string> {
  const id = `nuage_call_${plan}`;
  try {
    await stripe("GET", `/products/${id}`);
  } catch (err: any) {
    if (err?.status !== 404) throw err;
    await stripe("POST", "/products", { id, name: `Nuage Call ${PLANS[plan].name}`, metadata: { nuage_plan: plan } });
  }
  return id;
}

function planPriceData(product: string, plan: PlanId, interval: BillingInterval) {
  return {
    currency: "usd",
    product,
    unit_amount: interval === "year" ? PLANS[plan].yearCents : PLANS[plan].monthCents,
    recurring: { interval },
  };
}

async function ensureCustomer(orgId: string, email?: string | null): Promise<string> {
  const b = await ensureBillingRow(orgId);
  if (b.stripeCustomerId) return b.stripeCustomerId;
  const [org] = await db.select().from(organizations).where(eq(organizations.id, orgId)).limit(1);
  const customer = await stripe("POST", "/customers", {
    name: org?.name,
    email: email || undefined,
    metadata: { organization_id: orgId },
  }, `customer-${orgId}`);
  await updateBilling(orgId, { stripeCustomerId: customer.id });
  return customer.id;
}

/** Active users (admins and salespeople) count as seats. */
export async function activeSeatCount(orgId: string): Promise<number> {
  const [row] = await db.select({ n: sql<number>`count(*)::int` }).from(organizationMemberships)
    .where(and(
      eq(organizationMemberships.organizationId, orgId),
      eq(organizationMemberships.status, "active"),
      ne(organizationMemberships.role, "platform_admin"),
    ));
  return Math.max(1, Number(row?.n || 0));
}

export async function createSubscriptionCheckout(opts: {
  orgId: string; plan: PlanId; interval: BillingInterval; returnBase: string; email?: string | null;
}): Promise<string> {
  const { orgId, plan, interval, returnBase } = opts;
  const customer = await ensureCustomer(orgId, opts.email);
  const product = await ensureProduct(plan);
  const seats = await activeSeatCount(orgId);
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "subscription",
    customer,
    client_reference_id: orgId,
    line_items: [
      { price_data: planPriceData(product, plan, interval), quantity: seats },
      {
        price_data: { currency: "usd", unit_amount: DEPOSIT_CENTS, product_data: { name: "Nuage Call usage balance" } },
        quantity: 1,
      },
    ],
    subscription_data: { metadata: { organization_id: orgId, plan, interval } },
    metadata: { organization_id: orgId, kind: "subscription", plan, interval, deposit_cents: DEPOSIT_CENTS },
    allow_promotion_codes: true,
    success_url: `${returnBase}/subscription?checkout=success`,
    cancel_url: `${returnBase}/subscription?checkout=canceled`,
  });
  return session.url;
}

/** Checkout for adding funds to the usage balance by hand. */
export async function createFundsCheckout(opts: { orgId: string; amountCents: number; returnBase: string }): Promise<string> {
  const customer = await ensureCustomer(opts.orgId);
  const session = await stripe("POST", "/checkout/sessions", {
    mode: "payment",
    customer,
    client_reference_id: opts.orgId,
    line_items: [{
      price_data: { currency: "usd", unit_amount: opts.amountCents, product_data: { name: "Nuage Call usage balance" } },
      quantity: 1,
    }],
    payment_intent_data: { setup_future_usage: "off_session", metadata: { organization_id: opts.orgId, kind: "funds" } },
    metadata: { organization_id: opts.orgId, kind: "funds", amount_cents: opts.amountCents },
    success_url: `${opts.returnBase}/subscription?funds=success`,
    cancel_url: `${opts.returnBase}/subscription`,
  });
  return session.url;
}

export async function createPortalSession(orgId: string, returnUrl: string): Promise<string> {
  const b = await getBilling(orgId);
  if (!b?.stripeCustomerId) throw new StripeError("No billing account yet. Choose a plan first.", 400);
  const session = await stripe("POST", "/billing_portal/sessions", { customer: b.stripeCustomerId, return_url: returnUrl });
  return session.url;
}

/** Switches plan or interval on the existing subscription, prorated. */
export async function changePlan(orgId: string, plan: PlanId, interval: BillingInterval): Promise<void> {
  const b = await getBilling(orgId);
  if (!b?.stripeSubscriptionId || !b.stripeSubscriptionItemId) throw new StripeError("No active subscription", 400);
  const product = await ensureProduct(plan);
  await stripe("POST", `/subscriptions/${b.stripeSubscriptionId}`, {
    items: [{ id: b.stripeSubscriptionItemId, price_data: planPriceData(product, plan, interval), quantity: b.seats }],
    proration_behavior: "create_prorations",
    metadata: { organization_id: orgId, plan, interval },
  });
  await updateBilling(orgId, { plan, interval });
}

/** Keeps the Stripe seat count equal to the number of active users. */
export async function syncSeats(orgId: string): Promise<void> {
  const b = await getBilling(orgId);
  if (!b?.stripeSubscriptionItemId || !BILLED_STATUSES.includes(b.status) || !stripeConfigured()) return;
  const seats = await activeSeatCount(orgId);
  if (seats === b.seats) return;
  await stripe("POST", `/subscription_items/${b.stripeSubscriptionItemId}`, {
    quantity: seats,
    proration_behavior: "create_prorations",
  });
  await updateBilling(orgId, { seats });
  console.log(`[Billing] Seats for ${orgId}: ${b.seats} -> ${seats}`);
}

export async function syncAllSeats(): Promise<void> {
  if (!stripeConfigured()) return;
  const rows = await db.select({ id: orgBilling.organizationId }).from(orgBilling)
    .where(inArray(orgBilling.status, BILLED_STATUSES));
  for (const r of rows) {
    await syncSeats(r.id).catch((e) => console.error(`[Billing] Seat sync failed for ${r.id}:`, e?.message));
  }
}

// --------------------------------------------------------------- Top-ups --
const topupsInFlight = new Set<string>();
const TOPUP_RETRY_MS = 6 * 60 * 60 * 1000;

/** Charges the saved card when the balance drops below the threshold. */
export async function maybeAutoTopup(orgId: string): Promise<void> {
  if (!stripeConfigured()) return;
  const b = await getBilling(orgId);
  if (!b || !b.autoTopupEnabled || !b.stripeCustomerId || !b.stripePaymentMethodId) return;
  if (b.balanceCents >= b.topupThresholdCents) return;
  // After a failed charge, wait before trying the card again.
  if (b.lastTopupError && b.lastTopupAttemptAt && Date.now() - b.lastTopupAttemptAt.getTime() < TOPUP_RETRY_MS) return;
  await chargeSavedCard(orgId, b.topupAmountCents);
}

export async function chargeSavedCard(orgId: string, amountCents: number): Promise<{ ok: boolean; error?: string }> {
  if (topupsInFlight.has(orgId)) return { ok: false, error: "A top-up is already in progress" };
  topupsInFlight.add(orgId);
  try {
    const b = await getBilling(orgId);
    if (!b?.stripeCustomerId || !b.stripePaymentMethodId) return { ok: false, error: "No saved card" };
    await updateBilling(orgId, { lastTopupAttemptAt: new Date() });
    const pi = await stripe("POST", "/payment_intents", {
      amount: amountCents,
      currency: "usd",
      customer: b.stripeCustomerId,
      payment_method: b.stripePaymentMethodId,
      off_session: true,
      confirm: true,
      description: "Nuage Call usage balance top-up",
      metadata: { organization_id: orgId, kind: "topup" },
    }, `topup-${orgId}-${crypto.randomUUID()}`);
    if (pi.status === "succeeded") {
      await applyWallet(orgId, amountCents, "topup", "Automatic top-up", `pi:${pi.id}`);
      await updateBilling(orgId, { lastTopupError: null });
      return { ok: true };
    }
    const msg = `Card payment needs attention (${pi.status})`;
    await updateBilling(orgId, { lastTopupError: msg });
    return { ok: false, error: msg };
  } catch (err: any) {
    const msg = err?.message || "Top-up failed";
    await updateBilling(orgId, { lastTopupError: msg }).catch(() => {});
    console.error(`[Billing] Top-up failed for ${orgId}:`, msg);
    return { ok: false, error: msg };
  } finally {
    topupsInFlight.delete(orgId);
  }
}

// -------------------------------------------------------------- Webhooks --
export function verifyStripeSignature(rawBody: Buffer | string, header: string | undefined, secret: string, toleranceSec = 300): boolean {
  if (!header) return false;
  const parts = header.split(",").map((p) => p.split("="));
  const t = parts.find(([k]) => k === "t")?.[1];
  const sigs = parts.filter(([k]) => k === "v1").map(([, v]) => v);
  if (!t || sigs.length === 0) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > toleranceSec) return false;
  const expected = crypto.createHmac("sha256", secret).update(`${t}.${rawBody.toString()}`).digest("hex");
  const exp = Buffer.from(expected, "hex");
  return sigs.some((s) => {
    const got = Buffer.from(s, "hex");
    return got.length === exp.length && crypto.timingSafeEqual(got, exp);
  });
}

function mapSubscriptionStatus(s: string): string {
  if (s === "active" || s === "trialing") return "active";
  if (s === "past_due" || s === "unpaid") return "past_due";
  if (s === "canceled" || s === "incomplete_expired") return "canceled";
  return "incomplete";
}

async function orgIdForCustomer(customerId: string): Promise<string | undefined> {
  const [row] = await db.select({ id: orgBilling.organizationId }).from(orgBilling)
    .where(eq(orgBilling.stripeCustomerId, customerId)).limit(1);
  return row?.id;
}

async function applySubscription(orgId: string, sub: any) {
  const item = sub.items?.data?.find((i: any) => i.price?.recurring) || sub.items?.data?.[0];
  const plan = isPlanId(sub.metadata?.plan) ? sub.metadata.plan : undefined;
  const interval = item?.price?.recurring?.interval === "year" ? "year" : "month";
  const pm = typeof sub.default_payment_method === "string" ? sub.default_payment_method : sub.default_payment_method?.id;
  await updateBilling(orgId, {
    status: mapSubscriptionStatus(sub.status),
    stripeSubscriptionId: sub.id,
    stripeSubscriptionItemId: item?.id,
    seats: item?.quantity || 1,
    interval,
    ...(plan ? { plan } : {}),
    ...(pm ? { stripePaymentMethodId: pm } : {}),
  });
}

export async function handleStripeEvent(event: any): Promise<void> {
  const obj = event.data?.object || {};
  switch (event.type) {
    case "checkout.session.completed": {
      const orgId = obj.metadata?.organization_id || obj.client_reference_id;
      if (!orgId) return;
      const [known] = await db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, orgId)).limit(1);
      if (!known) return; // not an account in this database
      await ensureBillingRow(orgId);
      if (obj.customer) await updateBilling(orgId, { stripeCustomerId: obj.customer });

      if (obj.mode === "subscription" && obj.subscription) {
        const sub = await stripe("GET", `/subscriptions/${obj.subscription}`);
        await applySubscription(orgId, sub);
        const pm = typeof sub.default_payment_method === "string" ? sub.default_payment_method : sub.default_payment_method?.id;
        if (pm && obj.customer) {
          await stripe("POST", `/customers/${obj.customer}`, { invoice_settings: { default_payment_method: pm } })
            .catch((e) => console.error("[Billing] Could not set default card:", e?.message));
        }
        const deposit = Number(obj.metadata?.deposit_cents || 0);
        if (deposit > 0) await applyWallet(orgId, deposit, "deposit", "Signup usage balance", `cs:${obj.id}`);
      } else if (obj.mode === "payment" && obj.metadata?.kind === "funds" && obj.payment_status === "paid") {
        const amount = Number(obj.metadata?.amount_cents || obj.amount_total || 0);
        if (amount > 0) await applyWallet(orgId, amount, "topup", "Funds added", `cs:${obj.id}`);
        // Save the card used, so automatic top-ups can use it.
        if (obj.payment_intent) {
          const pi = await stripe("GET", `/payment_intents/${obj.payment_intent}`).catch(() => null);
          const b = await getBilling(orgId);
          if (pi?.payment_method && !b?.stripePaymentMethodId) {
            await updateBilling(orgId, { stripePaymentMethodId: pi.payment_method, lastTopupError: null });
          }
        }
      }
      return;
    }
    case "customer.subscription.created":
    case "customer.subscription.updated":
    case "customer.subscription.deleted": {
      const orgId = obj.metadata?.organization_id || (obj.customer && await orgIdForCustomer(obj.customer));
      if (!orgId) return;
      await applySubscription(orgId, obj);
      return;
    }
    case "customer.updated": {
      const orgId = await orgIdForCustomer(obj.id);
      const pm = obj.invoice_settings?.default_payment_method;
      if (orgId && pm) {
        await updateBilling(orgId, { stripePaymentMethodId: typeof pm === "string" ? pm : pm.id, lastTopupError: null });
      }
      return;
    }
    case "payment_intent.succeeded": {
      // Normally credited when the charge is made; this covers retries.
      if (obj.metadata?.kind !== "topup" || !obj.metadata?.organization_id) return;
      if (!(await getBilling(obj.metadata.organization_id))) return; // not an account in this database
      await applyWallet(obj.metadata.organization_id, obj.amount_received || obj.amount, "topup", "Automatic top-up", `pi:${obj.id}`);
      return;
    }
    default:
      return;
  }
}

// ---------------------------------------------------------------- Views ----
export async function billingSummary(orgId: string) {
  const b = await getBilling(orgId);
  if (!b) return { billed: false as const, stripeConfigured: stripeConfigured(), stripeMode: stripeMode() };
  const usage = await getPeriodUsage(orgId);
  const transactions = await db.select().from(walletTransactions)
    .where(eq(walletTransactions.organizationId, orgId))
    .orderBy(desc(walletTransactions.createdAt)).limit(25);
  return {
    billed: true as const,
    stripeConfigured: stripeConfigured(),
    stripeMode: stripeMode(),
    plan: b.plan,
    planName: (PLANS[b.plan as PlanId] || PLANS.starter).name,
    interval: b.interval,
    status: b.status,
    seats: b.seats,
    activeUsers: await activeSeatCount(orgId),
    period: currentPeriod(),
    usage,
    allowance: allowanceFor(b),
    balanceCents: b.balanceCents,
    hasCard: !!b.stripePaymentMethodId,
    hasCustomer: !!b.stripeCustomerId,
    autoTopupEnabled: b.autoTopupEnabled,
    topupThresholdCents: b.topupThresholdCents,
    topupAmountCents: b.topupAmountCents,
    lastTopupError: b.lastTopupError,
    transactions,
  };
}

export async function updateTopupSettings(orgId: string, s: { autoTopupEnabled?: boolean; topupThresholdCents?: number; topupAmountCents?: number }) {
  const patch: Partial<OrgBilling> = {};
  if (typeof s.autoTopupEnabled === "boolean") patch.autoTopupEnabled = s.autoTopupEnabled;
  if (Number.isInteger(s.topupThresholdCents) && s.topupThresholdCents! >= 0 && s.topupThresholdCents! <= 100000) patch.topupThresholdCents = s.topupThresholdCents;
  if (Number.isInteger(s.topupAmountCents) && s.topupAmountCents! >= 1000 && s.topupAmountCents! <= 100000) patch.topupAmountCents = s.topupAmountCents;
  await updateBilling(orgId, patch);
}

/** Every org with its billing state, for the platform admin view. */
export async function adminBillingOverview() {
  const period = currentPeriod();
  const rows = await db
    .select({
      organizationId: organizations.id,
      name: organizations.name,
      orgStatus: organizations.status,
      billing: orgBilling,
      usage: orgUsagePeriods,
    })
    .from(organizations)
    .leftJoin(orgBilling, eq(orgBilling.organizationId, organizations.id))
    .leftJoin(orgUsagePeriods, and(eq(orgUsagePeriods.organizationId, organizations.id), eq(orgUsagePeriods.period, period)))
    .orderBy(organizations.name);
  return rows.map((r) => ({
    organizationId: r.organizationId,
    name: r.name,
    orgStatus: r.orgStatus,
    billed: !!r.billing,
    status: r.billing?.status ?? "unmetered",
    plan: r.billing?.plan ?? null,
    interval: r.billing?.interval ?? null,
    seats: r.billing?.seats ?? null,
    balanceCents: r.billing?.balanceCents ?? null,
    minutes: r.usage?.minutes ?? 0,
    texts: r.usage?.texts ?? 0,
    overageCents: r.usage?.overageCents ?? 0,
    allowance: r.billing ? allowanceFor(r.billing) : null,
    lastTopupError: r.billing?.lastTopupError ?? null,
  }));
}

export async function ownerEmail(orgId: string): Promise<string | null> {
  const [row] = await db.select({ email: authUsers.email }).from(organizations)
    .innerJoin(authUsers, eq(authUsers.id, organizations.ownerUserId))
    .where(eq(organizations.id, orgId)).limit(1);
  return row?.email ?? null;
}
