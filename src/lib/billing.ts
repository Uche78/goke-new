import "server-only";
import Stripe from "stripe";
import { createAdminClient } from "@/lib/supabase/admin";
import { PRO_MONTHLY_CREDITS } from "@/lib/credits";

/**
 * Stripe billing helpers for the $10 credit pack and the Pro subscription
 * (GQ-017). Everything that changes a plan or grants credits runs here, from
 * the webhook, with the service role — never from the browser.
 */

export const getStripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!);

export const proPriceId = () => process.env.STRIPE_PRO_PRICE_ID?.trim() || null;

/** Subscription statuses that keep Pro on. past_due = Stripe is still retrying the card. */
const PRO_STATUSES = new Set<Stripe.Subscription.Status>(["active", "trialing", "past_due"]);

type Admin = ReturnType<typeof createAdminClient>;

export interface BillingProfile {
  id: string;
  plan: string | null;
  stripe_customer_id: string | null;
  stripe_subscription_id: string | null;
  subscription_status: string | null;
}

export const BILLING_PROFILE_COLUMNS = "id, plan, stripe_customer_id, stripe_subscription_id, subscription_status";

export function hasActivePro(p: Pick<BillingProfile, "plan" | "subscription_status"> | null | undefined) {
  return p?.plan === "pro" && PRO_STATUSES.has(p.subscription_status as Stripe.Subscription.Status);
}

/** The user's Stripe customer, created on first checkout and remembered on the profile. */
export async function getOrCreateCustomer(
  admin: Admin,
  stripe: Stripe,
  user: { id: string; email?: string | null }
): Promise<string> {
  const { data: profile, error } = await admin
    .from("profiles")
    .select("stripe_customer_id")
    .eq("id", user.id)
    .single();
  if (error) throw error;
  if (profile?.stripe_customer_id) return profile.stripe_customer_id;

  const customer = await stripe.customers.create(
    { email: user.email ?? undefined, metadata: { user_id: user.id } },
    // A double click must not create two customers
    { idempotencyKey: `goke-customer-${user.id}` }
  );

  // First writer wins; if another request saved one meanwhile, use that.
  const { data: saved } = await admin
    .from("profiles")
    .update({ stripe_customer_id: customer.id })
    .eq("id", user.id)
    .is("stripe_customer_id", null)
    .select("stripe_customer_id")
    .maybeSingle();
  if (saved?.stripe_customer_id) return saved.stripe_customer_id;

  const { data: again } = await admin.from("profiles").select("stripe_customer_id").eq("id", user.id).single();
  return again?.stripe_customer_id ?? customer.id;
}

async function profileForCustomer(admin: Admin, customerId: string): Promise<BillingProfile | null> {
  const { data } = await admin
    .from("profiles")
    .select(BILLING_PROFILE_COLUMNS)
    .eq("stripe_customer_id", customerId)
    .maybeSingle<BillingProfile>();
  return data ?? null;
}

const idOf = (v: string | { id: string } | null | undefined) => (typeof v === "string" ? v : v?.id ?? null);

/**
 * Copy a subscription's CURRENT state from Stripe onto the user's profile.
 * Always re-reads the subscription from Stripe, so out-of-order or repeated
 * webhooks can't leave stale state. Returns the profile it applied to.
 */
export async function syncSubscription(admin: Admin, stripe: Stripe, subscriptionId: string) {
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  const customerId = idOf(sub.customer);
  if (!customerId) return null;

  const profile = await profileForCustomer(admin, customerId);
  if (!profile) {
    console.error(`billing: no profile for customer ${customerId} (subscription ${sub.id})`);
    return null;
  }

  // Only Pro subscriptions count
  const isProPrice = sub.items.data.some((item) => item.price.id === proPriceId());
  if (!isProPrice) {
    console.warn(`billing: subscription ${sub.id} is not for the Pro price; ignored`);
    return profile;
  }

  const keepsPro = PRO_STATUSES.has(sub.status);
  // An old, ended subscription must not downgrade a newer one
  if (!keepsPro && profile.stripe_subscription_id && profile.stripe_subscription_id !== sub.id) {
    return profile;
  }

  const periodEnd = sub.items.data[0]?.current_period_end;
  const { error } = await admin
    .from("profiles")
    .update({
      plan: keepsPro ? "pro" : "free",
      stripe_subscription_id: sub.id,
      subscription_status: sub.status,
      subscription_current_period_end: periodEnd ? new Date(periodEnd * 1000).toISOString() : null,
      subscription_cancel_at_period_end: sub.cancel_at_period_end,
    })
    .eq("id", profile.id);
  if (error) throw error;

  return { ...profile, plan: keepsPro ? "pro" : "free" };
}

/**
 * A paid Pro invoice (first payment or a renewal): make sure the profile is
 * Pro, then top the balance up to the monthly allowance — once per invoice.
 */
export async function handlePaidInvoice(admin: Admin, stripe: Stripe, invoice: Stripe.Invoice) {
  const subscriptionId = idOf(invoice.parent?.subscription_details?.subscription);
  if (!subscriptionId) return { ignored: "not_a_subscription_invoice" as const };

  const forPro = invoice.lines.data.some((line) => {
    const price = line.pricing?.price_details?.price;
    return (typeof price === "string" ? price : price?.id) === proPriceId();
  });
  if (!forPro) return { ignored: "not_pro" as const };

  const profile = await syncSubscription(admin, stripe, subscriptionId);
  if (!profile) return { ignored: "no_profile" as const };

  const { data, error } = await admin.rpc("grant_pro_credits", {
    p_user_id: profile.id,
    p_invoice_id: invoice.id,
    p_target: PRO_MONTHLY_CREDITS,
  });
  if (error) throw error;
  return data as { granted: boolean; balance: number; added?: number };
}
