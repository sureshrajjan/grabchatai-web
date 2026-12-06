import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import type { Subscription, SubscriptionStatus } from "@paddle/paddle-node-sdk";
import { getPaddleClient, isNotFound, planForPrice } from "./paddle";
import type { PlanId } from "./site";

/**
 * Pro entitlement, stored on the Clerk user's privateMetadata.paddle (server-only,
 * users can't edit it). Paddle is the source of truth: the webhook and a daily
 * re-sync copy each subscription's latest state here.
 */

type PaidPlan = Exclude<PlanId, "free">;

export type SubscriptionRecord = {
  status: SubscriptionStatus;
  plan: PaidPlan | "unknown";
  /** End of the current paid period (Paddle currentBillingPeriod.endsAt). */
  periodEnd: string | null;
  /** Active, but scheduled to cancel at periodEnd instead of renewing. */
  cancelAtPeriodEnd?: boolean;
  /** Paddle customer ID (ctm_…), used to open the customer portal. */
  customerId?: string;
  /** Set when the payment was fully refunded or charged back — access is removed regardless of status. */
  revoked?: boolean;
  updatedAt: string;
};

export type BillingMetadata = {
  subscriptions?: Record<string, SubscriptionRecord>;
  /** When we last re-read every subscription from Paddle. */
  syncedAt?: string;
};

export type Entitlement = {
  pro: boolean;
  plan: PaidPlan | "free";
  /** Pro is paid up to this date (renews automatically unless cancelled). */
  until: string | null;
  /** True when Pro will end at `until` instead of renewing. */
  cancelled: boolean;
  /** In the free trial: nothing charged yet; the first charge is at `until` unless cancelled. */
  trialing: boolean;
  checkedAt: string;
};

/** How often /api/entitlement re-reads subscriptions from Paddle, in case a webhook was missed. */
export const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MIN_FORCED_SYNC_MS = 60 * 1000;

/** The subset of a subscription we read; webhook payloads and API responses both have it. */
type SubscriptionLike = Pick<Subscription, "id" | "status" | "customerId" | "items" | "currentBillingPeriod" | "scheduledChange">;

function toRecord(sub: SubscriptionLike, revoked?: boolean): SubscriptionRecord {
  return {
    status: sub.status,
    plan: planForPrice(sub.items[0]?.price?.id),
    periodEnd: sub.currentBillingPeriod?.endsAt ?? sub.scheduledChange?.effectiveAt ?? null,
    cancelAtPeriodEnd: sub.scheduledChange?.action === "cancel",
    customerId: sub.customerId,
    ...(revoked ? { revoked: true } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Does this subscription give Pro right now? A cancelled-at-period-end Paddle
 * subscription stays "active" until the period ends, then becomes "canceled".
 */
function grantsPro(rec: SubscriptionRecord) {
  if (rec.revoked) return false;
  return rec.status === "active" || rec.status === "trialing";
}

/** Will this subscription charge again at periodEnd? */
function renews(rec: SubscriptionRecord) {
  return grantsPro(rec) && !rec.cancelAtPeriodEnd;
}

export function computeEntitlement(meta: BillingMetadata | undefined, now = Date.now()): Entitlement {
  const granting = Object.values(meta?.subscriptions ?? {}).filter(grantsPro);
  const checkedAt = new Date(now).toISOString();
  if (granting.length === 0) return { pro: false, plan: "free", until: null, cancelled: false, trialing: false, checkedAt };

  // With several subscriptions, report the one that lasts longest.
  const best = granting.reduce((a, b) => (Date.parse(b.periodEnd ?? "") > Date.parse(a.periodEnd ?? "") ? b : a));
  return {
    pro: true,
    plan: best.plan === "unknown" ? "pro_monthly" : best.plan,
    until: best.periodEnd,
    cancelled: !granting.some(renews),
    trialing: best.status === "trialing",
    checkedAt,
  };
}

// ---------- Clerk storage ----------

export async function readBillingMetadata(userId: string): Promise<{ meta: BillingMetadata; email: string | null }> {
  const user = await (await clerkClient()).users.getUser(userId);
  return {
    meta: (user.privateMetadata?.paddle as BillingMetadata | undefined) ?? {},
    email: user.primaryEmailAddress?.emailAddress ?? null,
  };
}

/** Deep-merges into privateMetadata.paddle, so concurrent updates to different subscriptions don't clobber each other. */
async function writeBillingMetadata(userId: string, patch: BillingMetadata) {
  await (await clerkClient()).users.updateUserMetadata(userId, { privateMetadata: { paddle: patch } });
}

/** The email on a Paddle customer, or null if it can't be read. */
export async function customerEmail(customerId: string | null | undefined): Promise<string | null> {
  if (!customerId) return null;
  try {
    return (await getPaddleClient().customers.get(customerId)).email;
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
}

/**
 * Find the Clerk user for a Paddle subscription: custom_data.clerk_user_id set at
 * checkout first, then the Paddle customer's email (looked up only when needed).
 */
export async function resolveClerkUserId(customData: unknown, customerId: string | null | undefined) {
  const tagged = (customData as { clerk_user_id?: unknown } | null | undefined)?.clerk_user_id;
  if (typeof tagged === "string" && tagged) return tagged;
  const email = await customerEmail(customerId);
  if (!email) return null;
  const { data } = await (await clerkClient()).users.getUserList({ emailAddress: [email], limit: 2 });
  return data.length === 1 ? data[0].id : null;
}

// ---------- updates from Paddle ----------

/**
 * Re-read one subscription from Paddle (never trust event order) and store it on the user.
 * Returns false when the Clerk user doesn't exist (e.g. deleted) — nothing to retry.
 */
export async function syncSubscription(userId: string, subscriptionId: string): Promise<boolean> {
  const sub = await getPaddleClient().subscriptions.get(subscriptionId);
  let meta: BillingMetadata;
  try {
    ({ meta } = await readBillingMetadata(userId));
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
  const revoked = meta.subscriptions?.[subscriptionId]?.revoked;
  await writeBillingMetadata(userId, { subscriptions: { [subscriptionId]: toRecord(sub, revoked) } });
  return true;
}

/** A full refund or chargeback removes Pro for the subscription it paid for. */
export async function revokeSubscription(subscriptionId: string) {
  const sub = await getPaddleClient().subscriptions.get(subscriptionId);
  const userId = await resolveClerkUserId(sub.customData, sub.customerId);
  if (!userId) return null;

  let meta: BillingMetadata;
  try {
    ({ meta } = await readBillingMetadata(userId));
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
  const existing = meta.subscriptions?.[subscriptionId];
  const record: SubscriptionRecord = existing
    ? { ...existing, revoked: true, updatedAt: new Date().toISOString() }
    : toRecord(sub, true);
  await writeBillingMetadata(userId, { subscriptions: { [subscriptionId]: record } });
  return userId;
}

/**
 * Re-read every subscription this user has in Paddle: ones already stored on the user,
 * plus those of Paddle customers with their (Clerk-verified) email, unless tagged
 * for a different Clerk user. Catches missed webhooks.
 */
export async function syncAllFromPaddle(userId: string, email: string | null, meta: BillingMetadata) {
  const paddle = getPaddleClient();
  const found = new Map<string, Subscription>();

  // Already-known subscriptions (covers an email change since purchase).
  for (const id of Object.keys(meta.subscriptions ?? {})) {
    try {
      found.set(id, await paddle.subscriptions.get(id));
    } catch (err) {
      if (!isNotFound(err)) throw err;
    }
  }
  if (email) {
    const customerIds: string[] = [];
    for await (const customer of paddle.customers.list({ email: [email] })) {
      if (customer.email.toLowerCase() === email.toLowerCase()) customerIds.push(customer.id);
    }
    if (customerIds.length > 0) {
      for await (const sub of paddle.subscriptions.list({ customerId: customerIds })) {
        const owner = (sub.customData as { clerk_user_id?: unknown } | null)?.clerk_user_id;
        if (!owner || owner === userId) found.set(sub.id, sub);
      }
    }
  }

  const subscriptions: Record<string, SubscriptionRecord> = {};
  for (const [id, sub] of found) subscriptions[id] = toRecord(sub, meta.subscriptions?.[id]?.revoked);
  const next: BillingMetadata = { subscriptions, syncedAt: new Date().toISOString() };
  await writeBillingMetadata(userId, next);
  return { ...meta, ...next, subscriptions: { ...meta.subscriptions, ...subscriptions } };
}

/**
 * The user's current entitlement. Re-syncs from Paddle when the stored copy is
 * older than a day (or was never synced); if Paddle is unreachable, the stored copy is used.
 */
export async function getEntitlement(userId: string, opts: { forceSync?: boolean } = {}): Promise<Entitlement> {
  const { meta, email } = await readBillingMetadata(userId);
  const age = meta.syncedAt ? Date.now() - Date.parse(meta.syncedAt) : Infinity;
  const stale = age > SYNC_INTERVAL_MS;
  // A forced refresh (right after checkout) is allowed at most once a minute.
  const forced = opts.forceSync && age > MIN_FORCED_SYNC_MS;
  if (!stale && !forced) return computeEntitlement(meta);
  try {
    return computeEntitlement(await syncAllFromPaddle(userId, email, meta));
  } catch (err) {
    console.error("[entitlement] Paddle sync failed, using stored state", err);
    return computeEntitlement(meta);
  }
}

// ---------- customer actions (account page) ----------

/** Statuses with an unpaid or paused period: cancelling ends them now, since there's no paid time left to keep. */
const UNPAID: SubscriptionStatus[] = ["past_due", "paused"];

/**
 * Cancel (renew = false) or resume (renew = true) the signed-in user's subscriptions.
 * Cancelling an active subscription keeps Pro until the end of the paid period.
 * Only subscriptions stored on this user's own Clerk account are touched.
 * Returns how many subscriptions were changed.
 */
export async function setRenewal(userId: string, renew: boolean): Promise<number> {
  const { meta, email } = await readBillingMetadata(userId);
  // Re-read from Paddle first so we act on the current state.
  const fresh = await syncAllFromPaddle(userId, email, meta);
  const paddle = getPaddleClient();
  let changed = 0;

  for (const [id, rec] of Object.entries(fresh.subscriptions ?? {})) {
    if (rec.revoked) continue;
    if (renew) {
      if (!grantsPro(rec) || !rec.cancelAtPeriodEnd) continue;
      // Removing the scheduled cancellation makes it renew again.
      await paddle.subscriptions.update(id, { scheduledChange: null });
    } else if (grantsPro(rec)) {
      if (rec.cancelAtPeriodEnd) continue;
      await paddle.subscriptions.cancel(id, { effectiveFrom: "next_billing_period" });
    } else if (UNPAID.includes(rec.status)) {
      await paddle.subscriptions.cancel(id, { effectiveFrom: "immediately" });
    } else {
      continue;
    }
    await syncSubscription(userId, id);
    changed++;
  }
  return changed;
}

/** A Paddle customer-portal link (invoices, payment method, cancel), or null if the user never bought. */
export async function getPortalLink(userId: string): Promise<string | null> {
  const { meta, email } = await readBillingMetadata(userId);
  const find = (m: BillingMetadata) => Object.values(m.subscriptions ?? {}).find((r) => r.customerId)?.customerId;
  const customerId = find(meta) ?? find(await syncAllFromPaddle(userId, email, meta));
  if (!customerId) return null;
  const subscriptionIds = Object.entries(meta.subscriptions ?? {})
    .filter(([, r]) => r.customerId === customerId && !r.revoked)
    .map(([id]) => id);
  const session = await getPaddleClient().customerPortalSessions.create(customerId, subscriptionIds);
  return session.urls.general.overview;
}
