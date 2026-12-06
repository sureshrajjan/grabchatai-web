import { EventName, type EventEntity } from "@paddle/paddle-node-sdk";
import { emails, isEmailConfigured, sendEmail, type Email } from "@/lib/email";
import { customerEmail, resolveClerkUserId, revokeSubscription, syncSubscription } from "@/lib/entitlement";
import { getPaddleClient, planForPrice } from "@/lib/paddle";
import { plans } from "@/lib/site";

/**
 * Paddle webhook endpoint.
 * Configure in Paddle dashboard → Developer tools → Notifications → New destination:
 *   URL https://www.grabchatai.com/api/webhooks/paddle, events subscription.* and adjustment.*
 * and copy the destination's secret key into PADDLE_WEBHOOK_SECRET.
 *
 * Grants/removes Pro and sends customer emails here (never on the success-page redirect).
 */

const SUBSCRIPTION_EVENTS = new Set<string>([
  EventName.SubscriptionCreated,
  EventName.SubscriptionActivated,
  EventName.SubscriptionUpdated,
  EventName.SubscriptionCanceled,
  EventName.SubscriptionPastDue,
  EventName.SubscriptionPaused,
  EventName.SubscriptionResumed,
  EventName.SubscriptionTrialing,
]);

function planName(priceId: string | undefined) {
  const plan = planForPrice(priceId);
  return plan === "unknown" ? "Pro" : plans[plan].name;
}

/** The customer email to send for this event, if any. Paddle already sends receipts and invoices. */
async function emailFor(event: EventEntity): Promise<Email | null> {
  switch (event.eventType) {
    case EventName.SubscriptionTrialing:
    case EventName.SubscriptionActivated:
    case EventName.SubscriptionCanceled:
    case EventName.SubscriptionPastDue:
      break;
    default:
      return null;
  }
  const sub = event.data;
  const email = await customerEmail(sub.customerId);
  if (!email) return null;
  const c = { email };

  switch (event.eventType) {
    case EventName.SubscriptionTrialing:
      return emails.trialStarted(c, planName(sub.items[0]?.price?.id), sub.currentBillingPeriod?.endsAt ?? sub.nextBilledAt);
    case EventName.SubscriptionActivated:
      return emails.proWelcome(c, planName(sub.items[0]?.price?.id), sub.nextBilledAt);
    case EventName.SubscriptionCanceled:
      return emails.proCancelled(c);
    case EventName.SubscriptionPastDue:
      return emails.paymentProblem(c);
  }
}

export async function POST(request: Request) {
  const secret = process.env.PADDLE_WEBHOOK_SECRET;
  if (!secret) {
    console.error("[paddle-webhook] PADDLE_WEBHOOK_SECRET is not set");
    return new Response("Webhook not configured", { status: 500 });
  }

  // Verify against the raw body — never re-serialized JSON.
  const rawBody = await request.text();
  const signature = request.headers.get("paddle-signature") ?? "";
  let event: EventEntity;
  try {
    event = await getPaddleClient().webhooks.unmarshal(rawBody, secret, signature);
  } catch {
    return new Response("Invalid signature", { status: 401 });
  }

  // Update the user's Pro entitlement (stored on their Clerk account).
  try {
    if (SUBSCRIPTION_EVENTS.has(event.eventType) && "customData" in event.data && event.data.id) {
      const sub = event.data as { id: string; customData: unknown; customerId: string };
      const userId = await resolveClerkUserId(sub.customData, sub.customerId);
      if (userId && (await syncSubscription(userId, sub.id))) {
        console.info("[paddle-webhook] entitlement updated", { type: event.eventType, userId, subscription: sub.id });
      } else {
        // Nothing to retry: no matching account. getEntitlement() picks it up by email after sign-up.
        console.warn("[paddle-webhook] no Clerk user for subscription", { type: event.eventType, subscription: sub.id });
      }
    } else if (event.eventType === EventName.AdjustmentCreated || event.eventType === EventName.AdjustmentUpdated) {
      const adj = event.data;
      // Refunds need approval, so the approved state can arrive on adjustment.updated.
      const removesAccess = adj.action === "refund" || adj.action === "chargeback";
      if (removesAccess && adj.type === "full" && adj.status === "approved" && adj.subscriptionId) {
        const userId = await revokeSubscription(adj.subscriptionId);
        console.info("[paddle-webhook] full refund/chargeback — Pro revoked", { adjustment: adj.id, userId });
      }
    }
  } catch (err) {
    console.error("[paddle-webhook] entitlement update failed", { type: event.eventType, err });
    // Non-2xx makes Paddle retry this event later.
    return new Response("Entitlement update failed", { status: 500 });
  }

  try {
    const message = await emailFor(event);
    if (message) {
      if (!isEmailConfigured()) {
        console.warn("[paddle-webhook] RESEND_API_KEY / EMAIL_FROM not set — skipping email", { type: event.eventType });
      } else {
        // eventId is stable across Paddle's retries, so Resend sends at most one email per event.
        const id = await sendEmail(message, `paddle-${event.eventId}`);
        console.info("[paddle-webhook] email sent", { type: event.eventType, resendId: id });
      }
    }
  } catch (err) {
    console.error("[paddle-webhook] email failed", { type: event.eventType, err });
    // Non-2xx makes Paddle retry this event later.
    return new Response("Email delivery failed", { status: 500 });
  }

  // Respond with 2xx so Paddle doesn't retry.
  return Response.json({ received: true });
}
