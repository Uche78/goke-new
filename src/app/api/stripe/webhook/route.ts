import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { CREDIT_PACK_CREDITS, PRO_MONTHLY_CREDITS } from "@/lib/credits";

// Events that can mean "this Checkout session is now paid".
// async_payment_succeeded covers delayed methods (e.g. bank debits), where
// checkout.session.completed arrives first with payment_status = "unpaid".
const GRANT_EVENTS = new Set<Stripe.Event.Type>([
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stripe delivers webhooks at least once, so this handler must be safe to run
 * repeatedly for the same event. Credits are granted through the grant_credits
 * RPC, which records the session id under a unique index and adds to the
 * balance atomically: a repeat delivery is a no-op.
 *
 * Responses: 2xx tells Stripe "done, stop retrying"; 5xx asks it to retry.
 * Only return 5xx for failures a retry can fix (e.g. the database being down).
 */
export async function POST(request: Request) {
  const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!);
  const body = await request.text();
  const sig = request.headers.get("stripe-signature");

  if (!sig) return NextResponse.json({ error: "Missing signature" }, { status: 400 });

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (e) {
    console.error("Webhook signature verification failed:", e);
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  if (!GRANT_EVENTS.has(event.type)) {
    return NextResponse.json({ received: true });
  }

  const session = event.data.object as Stripe.Checkout.Session;

  // Not paid yet (delayed payment method): wait for async_payment_succeeded.
  if (session.payment_status !== "paid") {
    return NextResponse.json({ received: true, pending: true });
  }

  const userId = session.metadata?.user_id;
  const type = session.metadata?.type;

  // Not one of our sessions, or malformed: retrying won't help, so log and ack.
  if (!userId || !UUID_RE.test(userId)) {
    console.error(`stripe webhook: session ${session.id} has no valid user_id; not granting`);
    return NextResponse.json({ received: true, ignored: "missing_user_id" });
  }

  const nextReset = new Date();
  nextReset.setMonth(nextReset.getMonth() + 1);
  nextReset.setDate(1);
  nextReset.setHours(0, 0, 0, 0);

  let grant: {
    p_amount: number;
    p_type: "purchase" | "monthly_reset";
    p_credits_reset_at?: string;
    p_plan?: "pro";
  };

  if (type === "credit_pack") {
    const credits = Number(session.metadata?.credits ?? CREDIT_PACK_CREDITS);
    if (!Number.isInteger(credits) || credits <= 0 || credits > 1000) {
      console.error(`stripe webhook: session ${session.id} has invalid credits metadata; not granting`);
      return NextResponse.json({ received: true, ignored: "invalid_credits" });
    }
    grant = { p_amount: credits, p_type: "purchase" };
  } else if (type === "pro_subscription") {
    grant = {
      p_amount: PRO_MONTHLY_CREDITS,
      p_type: "monthly_reset",
      p_credits_reset_at: nextReset.toISOString(),
      p_plan: "pro",
    };
  } else {
    console.error(`stripe webhook: session ${session.id} has unknown type "${type}"; not granting`);
    return NextResponse.json({ received: true, ignored: "unknown_type" });
  }

  const { data, error } = await createAdminClient().rpc("grant_credits", {
    p_user_id: userId,
    p_stripe_session_id: session.id,
    ...grant,
  });

  // Permanent failures a retry can't fix: the user no longer exists (23503) or
  // grant_credits rejected the input (P0001). Log loudly for a manual fix and ack.
  if (error && (error.code === "23503" || error.code === "P0001")) {
    console.error(
      `stripe webhook: PAID SESSION NOT CREDITED — session ${session.id}, user ${userId}: ${error.code} ${error.message}`
    );
    return NextResponse.json({ received: true, ignored: "not_creditable" });
  }

  if (error) {
    // Database or network failure: ask Stripe to retry (safe — grants are idempotent).
    console.error(`stripe webhook: grant_credits failed for session ${session.id}:`, error);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }

  const result = data as { granted: boolean; balance: number | null } | null;
  if (result && !result.granted) {
    console.info(`stripe webhook: session ${session.id} already credited; ignoring repeat delivery`);
  }

  return NextResponse.json({ received: true, granted: result?.granted ?? false });
}
