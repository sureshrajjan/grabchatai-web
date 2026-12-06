import { NextResponse, type NextRequest } from "next/server";
import { getPaddleClient, getPriceId, isPaidPlan } from "@/lib/paddle";
import { currentUser } from "@clerk/nextjs/server";
import { getEntitlement } from "@/lib/entitlement";
import { trialPriceFor } from "@/lib/trial";

/**
 * Creates a Paddle transaction for the selected plan and returns its ID; the
 * browser opens it in Paddle's overlay checkout (Paddle.js). Requires a signed-in
 * Clerk user, whose email and name are attached as the Paddle customer, and whose
 * Clerk ID goes into custom_data so the webhook can link the subscription.
 * A first-time customer gets the plan's trial price instead (free for the trial,
 * then Paddle charges automatically).
 */
export async function POST(request: NextRequest) {
  const clerkUser = await currentUser();
  const email = clerkUser?.primaryEmailAddress?.emailAddress;
  if (!clerkUser || !email) {
    return NextResponse.json({ error: "Please sign in to upgrade.", code: "unauthenticated" }, { status: 401 });
  }

  let body: { plan?: unknown };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request body." }, { status: 400 });
  }

  if (!isPaidPlan(body.plan)) {
    return NextResponse.json({ error: "Unknown plan." }, { status: 400 });
  }

  const priceId = getPriceId(body.plan);
  if (!priceId || !process.env.PADDLE_API_KEY) {
    console.error(`[checkout] Missing Paddle configuration for plan "${body.plan}"`);
    return NextResponse.json(
      { error: "Checkout is not available yet. Please try again later." },
      { status: 503 },
    );
  }

  // Don't sell a second subscription to someone who already has Pro.
  try {
    const current = await getEntitlement(clerkUser.id, { forceSync: true });
    if (current.pro) {
      return NextResponse.json(
        { error: "You already have GrabChatAI Pro on this account.", code: "already_pro" },
        { status: 409 },
      );
    }
  } catch (err) {
    console.error("[checkout] Entitlement check failed; continuing to checkout", err);
  }

  const name = clerkUser.fullName || clerkUser.firstName || email.split("@")[0];

  try {
    const paddle = getPaddleClient();
    // Reuse the Paddle customer for this email (Paddle allows one per email), or create it.
    let customerId: string | undefined;
    for await (const c of paddle.customers.list({ email: [email] })) {
      if (c.email.toLowerCase() === email.toLowerCase()) {
        customerId = c.id;
        break;
      }
    }
    customerId ??= (await paddle.customers.create({ email, name })).id;

    let trialPrice: string | null = null;
    try {
      trialPrice = await trialPriceFor(body.plan, customerId);
    } catch (err) {
      console.error("[checkout] Trial check failed; continuing without a trial", err);
    }

    const transaction = await paddle.transactions.create({
      items: [{ priceId: trialPrice ?? priceId, quantity: 1 }],
      customerId,
      // Copied onto the subscription Paddle creates from this transaction.
      customData: { plan: body.plan, clerk_user_id: clerkUser.id, email, ...(trialPrice ? { trial: true } : {}) },
    });
    return NextResponse.json({ transactionId: transaction.id, trial: !!trialPrice });
  } catch (err) {
    console.error("[checkout] Failed to create Paddle transaction", err);
    return NextResponse.json(
      { error: "We couldn't start checkout. Please try again or contact support." },
      { status: 502 },
    );
  }
}
