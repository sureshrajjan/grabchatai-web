import { NextResponse, type NextRequest } from "next/server";
import { currentUser } from "@clerk/nextjs/server";
import { getPaddleClient, getPriceId, isPaidPlan } from "@/lib/paddle";
import { getEntitlement } from "@/lib/entitlement";

/**
 * Creates a Paddle transaction for the selected plan and returns its ID, which the
 * browser opens in the Paddle.js overlay checkout. Requires a signed-in Clerk user;
 * their Clerk ID goes into the transaction's custom data (set here on the server, so
 * it can't be tampered with) and is copied by Paddle onto the resulting subscription.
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

  try {
    const transaction = await getPaddleClient().transactions.create({
      items: [{ priceId, quantity: 1 }],
      customData: { clerk_user_id: clerkUser.id, plan: body.plan },
    });
    return NextResponse.json({ transactionId: transaction.id, email });
  } catch (err) {
    console.error("[checkout] Failed to create Paddle transaction", err);
    return NextResponse.json(
      { error: "We couldn't start checkout. Please try again or contact support." },
      { status: 502 },
    );
  }
}
