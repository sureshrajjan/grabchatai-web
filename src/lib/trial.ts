import "server-only";
import type { SubscriptionStatus } from "@paddle/paddle-node-sdk";
import { getPaddleClient, getTrialPriceId } from "./paddle";
import type { PlanId } from "./site";

/**
 * Free trial (length set on the trial prices in Paddle, shown from site.trial):
 * every customer's first subscription starts with it. A customer who has had any
 * subscription before (including a cancelled trial) pays from day one.
 */

const ALL_STATUSES: SubscriptionStatus[] = ["active", "trialing", "past_due", "paused", "canceled"];

async function hasHadSubscription(customerId: string) {
  for await (const _sub of getPaddleClient().subscriptions.list({ customerId: [customerId], status: ALL_STATUSES, perPage: 1 })) {
    void _sub;
    return true;
  }
  return false;
}

/** The plan's trial price if this customer qualifies, otherwise null (use the normal price). */
export async function trialPriceFor(plan: Exclude<PlanId, "free">, customerId: string): Promise<string | null> {
  const trialPrice = getTrialPriceId(plan);
  if (!trialPrice) return null;
  return (await hasHadSubscription(customerId)) ? null : trialPrice;
}
