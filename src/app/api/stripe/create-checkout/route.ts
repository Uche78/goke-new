import { NextResponse } from "next/server";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { CREDIT_PACK_PRICE_CENTS, CREDIT_PACK_CREDITS } from "@/lib/credits";
import { siteOrigin } from "@/lib/site-url";
import {
  BILLING_PROFILE_COLUMNS,
  getOrCreateCustomer,
  getStripe,
  hasActivePro,
  proPriceId,
  type BillingProfile,
} from "@/lib/billing";

// No body (older callers) means the credit pack.
const bodySchema = z.object({ product: z.enum(["credit_pack", "pro"]).default("credit_pack") });

export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const raw = await request.text();
    let json: unknown = {};
    if (raw) {
      try {
        json = JSON.parse(raw);
      } catch {
        return NextResponse.json({ error: "Invalid input" }, { status: 400 });
      }
    }
    const parsed = bodySchema.safeParse(json);
    if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
    const { product } = parsed.data;

    const admin = createAdminClient();
    const stripe = getStripe();
    const origin = siteOrigin(request);

    if (product === "pro") {
      const priceId = proPriceId();
      if (!priceId) {
        console.error("create-checkout: STRIPE_PRO_PRICE_ID is not set");
        return NextResponse.json({ error: "Pro isn't available right now. Please try again later." }, { status: 503 });
      }

      const { data: profile } = await admin
        .from("profiles")
        .select(BILLING_PROFILE_COLUMNS)
        .eq("id", user.id)
        .single<BillingProfile>();
      if (hasActivePro(profile)) {
        return NextResponse.json(
          { error: "already_pro", message: "You're already on Pro. Manage your subscription from your profile." },
          { status: 409 }
        );
      }

      const customer = await getOrCreateCustomer(admin, stripe, user);
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer,
        client_reference_id: user.id,
        line_items: [{ price: priceId, quantity: 1 }],
        metadata: { user_id: user.id, type: "pro_subscription" },
        subscription_data: { metadata: { user_id: user.id } },
        success_url: `${origin}/dashboard?pro=welcome`,
        cancel_url: `${origin}/pricing`,
      });
      return NextResponse.json({ url: session.url });
    }

    const customer = await getOrCreateCustomer(admin, stripe, user);
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      customer,
      client_reference_id: user.id,
      line_items: [
        {
          price_data: {
            currency: "usd",
            unit_amount: CREDIT_PACK_PRICE_CENTS,
            product_data: {
              name: `${CREDIT_PACK_CREDITS} Goke Credits`,
              description: "Spend on Career Analysis, Career Plans, Resume Optimization, and Interview Prep.",
            },
          },
          quantity: 1,
        },
      ],
      metadata: { user_id: user.id, type: "credit_pack", credits: String(CREDIT_PACK_CREDITS) },
      success_url: `${origin}/dashboard?credits=purchased`,
      cancel_url: `${origin}/dashboard`,
    });
    return NextResponse.json({ url: session.url });
  } catch (e) {
    console.error("stripe/create-checkout error:", e);
    return NextResponse.json({ error: "Internal server error" }, { status: 500 });
  }
}
