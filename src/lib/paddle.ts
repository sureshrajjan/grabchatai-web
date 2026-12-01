import "server-only";
import { Environment, Paddle } from "@paddle/paddle-node-sdk";
import type { PlanId } from "./site";

type PaidPlan = Exclude<PlanId, "free">;

let client: Paddle | undefined;

export function getPaddleClient() {
  if (client) return client;
  const apiKey = process.env.PADDLE_API_KEY;
  if (!apiKey) throw new Error("PADDLE_API_KEY is not set");
  client = new Paddle(apiKey, {
    environment: process.env.PADDLE_ENVIRONMENT === "production" ? Environment.production : Environment.sandbox,
  });
  return client;
}

/** Map each paid plan to the price ID (pri_…) created in the Paddle dashboard. */
export function getPriceId(plan: PaidPlan): string | undefined {
  const map: Record<PaidPlan, string | undefined> = {
    pro_monthly: process.env.PADDLE_PRICE_ID_MONTHLY,
    pro_yearly: process.env.PADDLE_PRICE_ID_YEARLY,
  };
  return map[plan];
}

/** The plan a Paddle price belongs to. */
export function planForPrice(priceId: string | undefined): PaidPlan | "unknown" {
  if (priceId && priceId === getPriceId("pro_yearly")) return "pro_yearly";
  if (priceId && priceId === getPriceId("pro_monthly")) return "pro_monthly";
  return "unknown";
}

export function isPaidPlan(value: unknown): value is PaidPlan {
  return value === "pro_monthly" || value === "pro_yearly";
}

/** Paddle API "not found" (also matches Clerk's 404s). */
export function isNotFound(err: unknown) {
  return typeof err === "object" && err !== null && (err as { status?: number }).status === 404;
}
