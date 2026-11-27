import "server-only";
import { clerkClient } from "@clerk/nextjs/server";
import type { Subscription, SubscriptionStatus } from "@paddle/paddle-node-sdk";
import { getPaddleClient, planForPrice, type PaidPlan } from "./paddle";

/**
 * Pro entitlement, stored on the Clerk user's privateMetadata.paddle (server-only,
 * users can't edit it). Paddle is the source of truth: the webhook and a daily
 * re-sync copy each subscription's latest state here.
 */

export type SubscriptionRecord = {
  status: SubscriptionStatus;
  plan: PaidPlan | "unknown";
  /** End of the current paid period (Paddle current_billing_period.ends_at). */
  periodEnd: string | null;
  /** True when the subscription is set to cancel at the end of the period. */
  cancelScheduled: boolean;
  /** Paddle customer ID (ctm_…), used to open the customer portal. */
  customerId?: string;
  /** Set when the payment was fully refunded or charged back — access is removed regardless of status. */
  revoked?: boolean;
  updatedAt: string;
};

export type PaddleMetadata = {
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
  checkedAt: string;
};

/** How often /api/entitlement re-reads subscriptions from Paddle, in case a webhook was missed. */
export const SYNC_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MIN_FORCED_SYNC_MS = 60 * 1000;

function toRecord(sub: Subscription, revoked?: boolean): SubscriptionRecord {
  return {
    status: sub.status,
    plan: planForPrice(sub.items[0]?.price?.id),
    periodEnd: sub.currentBillingPeriod?.endsAt ?? null,
    cancelScheduled: sub.scheduledChange?.action === "cancel",
    customerId: sub.customerId,
    ...(revoked ? { revoked: true } : {}),
    updatedAt: new Date().toISOString(),
  };
}

/**
 * Does this subscription give Pro right now? Paddle keeps a subscription "active"
 * until the end of the paid period even after the customer cancels, and marks it
 * "past_due" while it retries a failed renewal — access continues during those retries.
 */
function grantsPro(rec: SubscriptionRecord) {
  if (rec.revoked) return false;
  return rec.status === "active" || rec.status === "trialing" || rec.status === "past_due";
}

export function computeEntitlement(meta: PaddleMetadata | undefined, now = Date.now()): Entitlement {
  const granting = Object.values(meta?.subscriptions ?? {}).filter(grantsPro);
  const checkedAt = new Date(now).toISOString();
  if (granting.length === 0) return { pro: false, plan: "free", until: null, cancelled: false, checkedAt };

  // With several subscriptions, report the one that lasts longest.
  const best = granting.reduce((a, b) => (Date.parse(b.periodEnd ?? "") > Date.parse(a.periodEnd ?? "") ? b : a));
  return {
    pro: true,
    plan: best.plan === "unknown" ? "pro_monthly" : best.plan,
    until: best.periodEnd,
    cancelled: granting.every((r) => r.cancelScheduled),
    checkedAt,
  };
}

// ---------- Clerk storage ----------

export async function readPaddleMetadata(userId: string): Promise<{ meta: PaddleMetadata; email: string | null }> {
  const user = await (await clerkClient()).users.getUser(userId);
  return {
    meta: (user.privateMetadata?.paddle as PaddleMetadata | undefined) ?? {},
    email: user.primaryEmailAddress?.emailAddress ?? null,
  };
}

/** Deep-merges into privateMetadata.paddle, so concurrent updates to different subscriptions don't clobber each other. */
async function writePaddleMetadata(userId: string, patch: PaddleMetadata) {
  await (await clerkClient()).users.updateUserMetadata(userId, { privateMetadata: { paddle: patch } });
}

/** The Paddle customer's email and name. */
export async function getCustomer(customerId: string) {
  const customer = await getPaddleClient().customers.get(customerId);
  return { email: customer.email, name: customer.name };
}

/** Find the Clerk user for a Paddle event: checkout custom data first, then the customer's email. */
export async function resolveClerkUserId(customData: unknown, email: string | null | undefined) {
  const tagged = (customData as Record<string, unknown> | null | undefined)?.clerk_user_id;
  if (typeof tagged === "string" && tagged) return tagged;
  if (!email) return null;
  const { data } = await (await clerkClient()).users.getUserList({ emailAddress: [email], limit: 2 });
  return data.length === 1 ? data[0].id : null;
}

// ---------- updates from Paddle ----------

function isNotFound(err: unknown) {
  return typeof err === "object" && err !== null && (err as { status?: number }).status === 404;
}

/**
 * Re-read one subscription from Paddle (never trust event order) and store it on the user.
 * Returns false when the Clerk user doesn't exist (e.g. deleted) — nothing to retry.
 */
export async function syncSubscription(userId: string, subscriptionId: string): Promise<boolean> {
  const sub = await getPaddleClient().subscriptions.get(subscriptionId);
  let meta: PaddleMetadata;
  try {
    ({ meta } = await readPaddleMetadata(userId));
  } catch (err) {
    if (isNotFound(err)) return false;
    throw err;
  }
  const revoked = meta.subscriptions?.[subscriptionId]?.revoked;
  await writePaddleMetadata(userId, { subscriptions: { [subscriptionId]: toRecord(sub, revoked) } });
  return true;
}

/** A full refund or a chargeback removes Pro for that subscription. */
export async function revokeSubscription(subscriptionId: string) {
  const sub = await getPaddleClient().subscriptions.get(subscriptionId);
  const { email } = await getCustomer(sub.customerId);
  const userId = await resolveClerkUserId(sub.customData, email);
  if (!userId) return null;

  try {
    await readPaddleMetadata(userId);
  } catch (err) {
    if (isNotFound(err)) return null;
    throw err;
  }
  await writePaddleMetadata(userId, { subscriptions: { [subscriptionId]: toRecord(sub, true) } });
  return userId;
}

/**
 * Re-read every subscription this user has in Paddle: ones tagged with their Clerk ID,
 * plus untagged ones under their (Clerk-verified) email. Catches missed webhooks.
 */
export async function syncAllFromPaddle(userId: string, email: string | null, meta: PaddleMetadata) {
  const paddle = getPaddleClient();
  const found = new Map<string, Subscription>();

  // Already-known subscriptions (covers an email change since purchase).
  for (const id of Object.keys(meta.subscriptions ?? {})) {
    found.set(id, await paddle.subscriptions.get(id));
  }
  if (email) {
    const customerIds: string[] = [];
    for await (const customer of paddle.customers.list({ email: [email] })) {
      if (customer.email.toLowerCase() === email.toLowerCase()) customerIds.push(customer.id);
    }
    if (customerIds.length > 0) {
      for await (const sub of paddle.subscriptions.list({ customerId: customerIds })) {
        const owner = (sub.customData as Record<string, unknown> | null)?.clerk_user_id;
        if (!owner || owner === userId) found.set(sub.id, sub);
      }
    }
  }

  const subscriptions: Record<string, SubscriptionRecord> = {};
  for (const [id, sub] of found) subscriptions[id] = toRecord(sub, meta.subscriptions?.[id]?.revoked);
  const next: PaddleMetadata = { subscriptions, syncedAt: new Date().toISOString() };
  await writePaddleMetadata(userId, next);
  return { ...meta, ...next, subscriptions: { ...meta.subscriptions, ...subscriptions } };
}

/**
 * The user's current entitlement. Re-syncs from Paddle when the stored copy is
 * older than a day (or was never synced); if Paddle is unreachable, the stored copy is used.
 */
export async function getEntitlement(userId: string, opts: { forceSync?: boolean } = {}): Promise<Entitlement> {
  const { meta, email } = await readPaddleMetadata(userId);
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

/**
 * Cancel (renew = false) or resume (renew = true) the signed-in user's subscriptions.
 * Cancelling an active subscription keeps Pro until the end of the paid period; a
 * past-due or paused one has no paid time left, so it ends now.
 * Only subscriptions stored on this user's own Clerk account are touched.
 * Returns how many subscriptions were changed.
 */
export async function setRenewal(userId: string, renew: boolean): Promise<number> {
  const { meta, email } = await readPaddleMetadata(userId);
  // Re-read from Paddle first so we act on the current state.
  const fresh = await syncAllFromPaddle(userId, email, meta);
  const paddle = getPaddleClient();
  let changed = 0;

  for (const [id, rec] of Object.entries(fresh.subscriptions ?? {})) {
    if (rec.revoked) continue;
    if (renew) {
      if (!grantsPro(rec) || !rec.cancelScheduled) continue;
      // Removing the scheduled cancellation makes it renew again.
      await paddle.subscriptions.update(id, { scheduledChange: null });
    } else if (rec.status === "active" || rec.status === "trialing") {
      if (rec.cancelScheduled) continue;
      await paddle.subscriptions.cancel(id, { effectiveFrom: "next_billing_period" });
    } else if (rec.status === "past_due" || rec.status === "paused") {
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
  const { meta, email } = await readPaddleMetadata(userId);
  const find = (m: PaddleMetadata) => Object.values(m.subscriptions ?? {}).find((r) => r.customerId)?.customerId;
  // Records saved before customerId was stored need one sync.
  const fresh = find(meta) ? meta : await syncAllFromPaddle(userId, email, meta);
  const customerId = find(fresh);
  if (!customerId) return null;
  const subscriptionIds = Object.entries(fresh.subscriptions ?? {})
    .filter(([, r]) => r.customerId === customerId && !r.revoked)
    .map(([id]) => id);
  const session = await getPaddleClient().customerPortalSessions.create(customerId, subscriptionIds);
  return session.urls.general.overview;
}
