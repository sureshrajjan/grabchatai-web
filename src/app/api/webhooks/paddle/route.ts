import { EventName, type EventEntity } from "@paddle/paddle-node-sdk";
import { emails, isEmailConfigured, sendEmail, type Email } from "@/lib/email";
import { getCustomer, resolveClerkUserId, revokeSubscription, syncSubscription } from "@/lib/entitlement";
import { getPaddleClient, planForPrice } from "@/lib/paddle";
import { plans } from "@/lib/site";

/**
 * Paddle webhook endpoint.
 * Configure in Paddle → Developer tools → Notifications → New destination:
 *   URL https://www.grabchatai.com/api/webhooks/paddle
 *   Events: subscription.* and adjustment.created / adjustment.updated
 * and copy the destination's secret key into PADDLE_WEBHOOK_SECRET.
 *
 * Grants/removes Pro and sends customer emails here (never on the success-page redirect).
 */

/** The subscription a subscription.* event is about, or null for other events. */
function subscriptionOf(event: EventEntity) {
  switch (event.eventType) {
    case EventName.SubscriptionCreated:
    case EventName.SubscriptionActivated:
    case EventName.SubscriptionUpdated:
    case EventName.SubscriptionCanceled:
    case EventName.SubscriptionPastDue:
    case EventName.SubscriptionPaused:
    case EventName.SubscriptionResumed:
    case EventName.SubscriptionTrialing:
      return event.data;
    default:
      return null;
  }
}

type Customer = { email: string; name: string | null };

/** The customer email to send for this event, if any. Paddle already sends receipts and dunning emails. */
function emailFor(event: EventEntity, customer: Customer): Email | null {
  switch (event.eventType) {
    case EventName.SubscriptionActivated: {
      const plan = planForPrice(event.data.items[0]?.price?.id);
      const planName = plan === "unknown" ? "Pro" : plans[plan].name;
      return emails.proWelcome(customer, planName, event.data.nextBilledAt);
    }
    case EventName.SubscriptionCanceled:
      return emails.proCancelled(customer);
    case EventName.SubscriptionPastDue:
      return emails.paymentProblem(customer);
    default:
      return null;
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

  let customer: Customer | null = null;
  const sub = subscriptionOf(event);

  // Update the user's Pro entitlement (stored on their Clerk account).
  try {
    if (sub) {
      customer = await getCustomer(sub.customerId);
      const userId = await resolveClerkUserId(sub.customData, customer.email);
      if (userId && (await syncSubscription(userId, sub.id))) {
        console.info("[paddle-webhook] entitlement updated", { type: event.eventType, userId, subscription: sub.id });
      } else {
        // Nothing to retry: no matching account. getEntitlement() picks it up by email after sign-up.
        console.warn("[paddle-webhook] no Clerk user for subscription", { type: event.eventType, userId, subscription: sub.id });
      }
    } else if (
      (event.eventType === EventName.AdjustmentCreated || event.eventType === EventName.AdjustmentUpdated) &&
      event.data.subscriptionId &&
      event.data.status === "approved" &&
      ((event.data.action === "refund" && event.data.type === "full") || event.data.action === "chargeback")
    ) {
      const userId = await revokeSubscription(event.data.subscriptionId);
      console.info("[paddle-webhook] Pro revoked", { action: event.data.action, subscription: event.data.subscriptionId, userId });
    }
  } catch (err) {
    console.error("[paddle-webhook] entitlement update failed", { type: event.eventType, err });
    // Non-2xx makes Paddle retry this event later.
    return new Response("Entitlement update failed", { status: 500 });
  }

  const message = customer ? emailFor(event, customer) : null;
  if (message) {
    if (!isEmailConfigured()) {
      console.warn("[paddle-webhook] RESEND_API_KEY / EMAIL_FROM not set — skipping email", { type: event.eventType });
    } else {
      try {
        // event_id is stable across Paddle's retries, so Resend sends at most one email per event.
        const id = await sendEmail(message, `paddle-${event.eventId}`);
        console.info("[paddle-webhook] email sent", { type: event.eventType, resendId: id });
      } catch (err) {
        console.error("[paddle-webhook] email failed", { type: event.eventType, err });
        // Non-2xx makes Paddle retry this event later.
        return new Response("Email delivery failed", { status: 500 });
      }
    }
  }

  // Respond with 2xx so Paddle doesn't retry.
  return Response.json({ received: true });
}
