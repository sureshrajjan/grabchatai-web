import "server-only";
import { Environment, Paddle } from "@paddle/paddle-node-sdk";
import type { PlanId } from "./site";

type PaidPlan = Exclude<PlanId, "free">;

/**
 * Sandbox or production, taken from the API key itself (pdl_sdbx_… / pdl_live_…)
 * so the key and the environment can never disagree. PADDLE_ENVIRONMENT overrides it.
 */
function environment(apiKey: string): Environment {
  const forced = process.env.PADDLE_ENVIRONMENT;
  if (forced === "production" || forced === "sandbox") return Environment[forced];
  return apiKey.startsWith("pdl_live_") ? Environment.production : Environment.sandbox;
}

let client: Paddle | undefined;

export function getPaddleClient() {
  const apiKey = process.env.PADDLE_API_KEY;
  if (!apiKey) throw new Error("PADDLE_API_KEY is not set");
  client ??= new Paddle(apiKey, { environment: environment(apiKey) });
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
