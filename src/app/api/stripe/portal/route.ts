import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { getStripe } from "@/lib/billing";
import { siteOrigin } from "@/lib/site-url";

/** Opens Stripe's Customer Portal (cancel, change card, invoices) for the signed-in user. */
export async function POST(request: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const { data: profile } = await createAdminClient()
      .from("profiles")
      .select("stripe_customer_id")
      .eq("id", user.id)
      .single();
    if (!profile?.stripe_customer_id) {
      return NextResponse.json({ error: "No billing account yet." }, { status: 404 });
    }

    const origin = siteOrigin(request);
    const session = await getStripe().billingPortal.sessions.create({
      customer: profile.stripe_customer_id,
      return_url: `${origin}/profile`,
    });
    return NextResponse.json({ url: session.url });
  } catch (e) {
    console.error("stripe/portal error:", e);
    return NextResponse.json({ error: "Couldn't open billing. Please try again." }, { status: 500 });
  }
}
