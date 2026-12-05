import { NextResponse } from "next/server";
import type Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { CREDIT_PACK_CREDITS } from "@/lib/credits";
import { getStripe, handlePaidInvoice, syncSubscription } from "@/lib/billing";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Stripe delivers webhooks at least once and not necessarily in order, so
 * every branch here is safe to repeat:
 *  - credit pack: grant_credits is idempotent per Checkout session (GQ-004)
 *  - Pro: plan/status are re-read from Stripe on every event (syncSubscription),
 *    and monthly credits are granted once per paid invoice (grant_pro_credits)
 *
 * Responses: 2xx = "done, stop retrying"; 5xx = "retry" — only for failures a
 * retry can fix (database / Stripe API unavailable).
 *
 * Endpoint events: checkout.session.completed,
 * checkout.session.async_payment_succeeded, invoice.paid,
 * invoice.payment_failed, customer.subscription.created/updated/deleted.
 */
export async function POST(request: Request) {
  const stripe = getStripe();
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

  const admin = createAdminClient();

  try {
    switch (event.type) {
      case "checkout.session.completed":
      case "checkout.session.async_payment_succeeded": {
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === "subscription") {
          // Link the subscription to the profile now; credits come with invoice.paid
          const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
          if (subscriptionId) await syncSubscription(admin, stripe, subscriptionId);
          return NextResponse.json({ received: true, linked: !!subscriptionId });
        }
        return await handleCreditPack(admin, session);
      }

      case "invoice.paid": {
        const result = await handlePaidInvoice(admin, stripe, event.data.object as Stripe.Invoice);
        return NextResponse.json({ received: true, ...result });
      }

      case "invoice.payment_failed": {
        // Stripe keeps retrying; the subscription goes past_due (Pro stays on)
        // and, if every retry fails, is cancelled -> customer.subscription.deleted.
        const invoice = event.data.object as Stripe.Invoice;
        const sub = invoice.parent?.subscription_details?.subscription;
        const subscriptionId = typeof sub === "string" ? sub : sub?.id;
        console.warn(`stripe webhook: payment failed for invoice ${invoice.id} (subscription ${subscriptionId ?? "-"})`);
        if (subscriptionId) await syncSubscription(admin, stripe, subscriptionId);
        return NextResponse.json({ received: true });
      }

      case "customer.subscription.created":
      case "customer.subscription.updated":
      case "customer.subscription.deleted": {
        await syncSubscription(admin, stripe, (event.data.object as Stripe.Subscription).id);
        return NextResponse.json({ received: true });
      }

      default:
        return NextResponse.json({ received: true });
    }
  } catch (e) {
    // Database or Stripe API failure: ask Stripe to retry (every branch is idempotent).
    console.error(`stripe webhook: ${event.type} ${event.id} failed:`, e);
    return NextResponse.json({ error: "Handler failed" }, { status: 500 });
  }
}

type Admin = ReturnType<typeof createAdminClient>;

/** $10 credit pack (one-time Checkout payment). Unchanged behaviour from GQ-004. */
async function handleCreditPack(admin: Admin, session: Stripe.Checkout.Session) {
  // Not paid yet (delayed payment method): wait for async_payment_succeeded.
  if (session.payment_status !== "paid") {
    return NextResponse.json({ received: true, pending: true });
  }

  const userId = session.metadata?.user_id;
  if (!userId || !UUID_RE.test(userId)) {
    console.error(`stripe webhook: session ${session.id} has no valid user_id; not granting`);
    return NextResponse.json({ received: true, ignored: "missing_user_id" });
  }

  if (session.metadata?.type !== "credit_pack") {
    console.error(`stripe webhook: session ${session.id} has unknown type "${session.metadata?.type}"; not granting`);
    return NextResponse.json({ received: true, ignored: "unknown_type" });
  }

  const credits = Number(session.metadata?.credits ?? CREDIT_PACK_CREDITS);
  if (!Number.isInteger(credits) || credits <= 0 || credits > 1000) {
    console.error(`stripe webhook: session ${session.id} has invalid credits metadata; not granting`);
    return NextResponse.json({ received: true, ignored: "invalid_credits" });
  }

  const { data, error } = await admin.rpc("grant_credits", {
    p_user_id: userId,
    p_stripe_session_id: session.id,
    p_amount: credits,
    p_type: "purchase",
  });

  // Permanent failures a retry can't fix: the user no longer exists (23503) or
  // grant_credits rejected the input (P0001). Log loudly for a manual fix and ack.
  if (error && (error.code === "23503" || error.code === "P0001")) {
    console.error(
      `stripe webhook: PAID SESSION NOT CREDITED — session ${session.id}, user ${userId}: ${error.code} ${error.message}`
    );
    return NextResponse.json({ received: true, ignored: "not_creditable" });
  }
  if (error) throw error;

  const result = data as { granted: boolean; balance: number | null } | null;
  if (result && !result.granted) {
    console.info(`stripe webhook: session ${session.id} already credited; ignoring repeat delivery`);
  }
  return NextResponse.json({ received: true, granted: result?.granted ?? false });
}
