import type { Metadata } from "next";
import { format } from "date-fns";
import { Check, Crown, Zap } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { CheckoutButton } from "@/components/billing/checkout-button";
import { ManageSubscriptionButton } from "@/components/billing/manage-subscription-button";
import { getSessionUser } from "@/lib/org/access";
import { createAdminClient } from "@/lib/supabase/admin";
import { hasActivePro } from "@/lib/billing";
import { CREDIT_COSTS, CREDIT_PACK_CREDITS, PRO_MONTHLY_CREDITS } from "@/lib/credits";

export const metadata: Metadata = {
  title: "Pricing | Goke",
  description:
    "Start free with one run of every Goke career tool. Buy credits as you need them, or go Pro for 50 credits every month.",
  alternates: { canonical: `${process.env.NEXT_PUBLIC_SITE_URL}/pricing` },
};

// Shows the visitor's own plan, so it can't be a static page
export const dynamic = "force-dynamic";

const COSTS = [
  { label: "Career Analysis", credits: CREDIT_COSTS.career_analysis },
  { label: "Career Plan — 1 month", credits: CREDIT_COSTS.career_plan_1mo },
  { label: "Career Plan — 3 or 6 months", credits: CREDIT_COSTS.career_plan_3mo },
  { label: "Resume Optimization", credits: CREDIT_COSTS.resume_optimization },
  { label: "Interview Prep", credits: CREDIT_COSTS.interview_prep },
];

function Feature({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <li className={`flex items-start gap-2 text-sm ${dark ? "text-white/85" : "text-foreground"}`}>
      <Check size={16} strokeWidth={2} className={`mt-0.5 shrink-0 ${dark ? "text-[#9cc9b6]" : "text-accent"}`} />
      {children}
    </li>
  );
}

export default async function PricingPage() {
  const user = await getSessionUser();
  const { data: profile } = user
    ? await createAdminClient()
        .from("profiles")
        .select("plan, subscription_status, subscription_current_period_end, subscription_cancel_at_period_end")
        .eq("id", user.id)
        .maybeSingle()
    : { data: null };
  const isPro = hasActivePro(profile);
  const renews = profile?.subscription_current_period_end
    ? format(new Date(profile.subscription_current_period_end), "MMMM d, yyyy")
    : null;

  return (
    <div className="py-12 md:py-20 bg-[#f0eee4]">
      <div className="container mx-auto px-4 max-w-5xl">
        <div className="text-center mb-10 md:mb-14">
          <h1 className="text-3xl md:text-5xl font-bold text-foreground mb-4">Simple, honest pricing</h1>
          <p className="text-muted-foreground text-base md:text-lg max-w-2xl mx-auto">
            Try every tool once for free. After that, pay as you go with credits, or go Pro for a monthly allowance.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {/* Free */}
          <div className="rounded-2xl border border-white bg-card p-7 flex flex-col gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-2">Free</p>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-bold text-foreground">$0</span>
              </div>
              <p className="text-sm text-muted-foreground mt-2">One free run of each tool.</p>
            </div>
            <ul className="space-y-2 flex-1">
              <Feature>1 Career Analysis</Feature>
              <Feature>1 Career Plan (1 month)</Feature>
              <Feature>1 Resume Optimization</Feature>
              <Feature>1 Interview Prep</Feature>
            </ul>
            {user ? (
              <ButtonLink href="/dashboard" variant="outline" className="w-full justify-center">
                Go to dashboard
              </ButtonLink>
            ) : (
              <ButtonLink href="/signup?redirectTo=%2Fcareer-analysis%2Fnew" variant="outline" className="w-full justify-center">
                Get started free
              </ButtonLink>
            )}
          </div>

          {/* Credit pack */}
          <div className="rounded-2xl border border-white bg-card p-7 flex flex-col gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-muted-foreground mb-2 flex items-center gap-1.5">
                <Zap size={14} className="text-accent" /> Credit pack
              </p>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-bold text-foreground">$10</span>
                <span className="text-muted-foreground text-sm">/ one-time</span>
              </div>
              <p className="text-sm text-muted-foreground mt-2">{CREDIT_PACK_CREDITS} credits that never expire.</p>
            </div>
            <ul className="space-y-2 flex-1">
              <Feature>{CREDIT_PACK_CREDITS} credits for any tool</Feature>
              <Feature>Career Plans for 1, 3 or 6 months</Feature>
              <Feature>Buy again whenever you need more</Feature>
            </ul>
            {user ? (
              <CheckoutButton product="credit_pack" variant="outline" className="w-full">
                Buy {CREDIT_PACK_CREDITS} credits — $10
              </CheckoutButton>
            ) : (
              <ButtonLink href="/signup?redirectTo=%2Fpricing" variant="outline" className="w-full justify-center">
                Sign up to buy credits
              </ButtonLink>
            )}
          </div>

          {/* Pro */}
          <div className="rounded-2xl border border-white bg-[#2a5144] p-7 flex flex-col gap-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-widest text-white/75 mb-2 flex items-center gap-1.5">
                <Crown size={14} className="text-[#9cc9b6]" /> Pro
              </p>
              <div className="flex items-baseline gap-1">
                <span className="text-4xl font-bold text-white">$29</span>
                <span className="text-white/75 text-sm">/ month</span>
              </div>
              <p className="text-sm text-white/85 mt-2">
                {PRO_MONTHLY_CREDITS} credits every month — enough for about 20 analyses, optimizations or plans.
              </p>
            </div>
            <ul className="space-y-2 flex-1">
              <Feature dark>Balance topped up to {PRO_MONTHLY_CREDITS} credits each month</Feature>
              <Feature dark>Credits you bought on top are kept</Feature>
              <Feature dark>Every tool, including 3- and 6-month plans</Feature>
              <Feature dark>Cancel anytime — Pro lasts until the end of the paid month</Feature>
            </ul>
            {isPro ? (
              <div className="space-y-2">
                <p className="text-sm text-white/90 text-center">
                  {profile?.subscription_cancel_at_period_end
                    ? `You're on Pro until ${renews ?? "the end of this period"}.`
                    : `You're on Pro${renews ? ` · renews ${renews}` : ""}.`}
                </p>
                <ManageSubscriptionButton className="w-full" />
              </div>
            ) : user ? (
              <CheckoutButton product="pro" className="w-full">
                Go Pro — $29/month
              </CheckoutButton>
            ) : (
              <ButtonLink href="/signup?redirectTo=%2Fpricing" className="w-full justify-center">
                Sign up to go Pro
              </ButtonLink>
            )}
          </div>
        </div>

        {/* What credits buy */}
        <div className="mt-12 max-w-xl mx-auto rounded-2xl border border-white bg-card p-6">
          <h2 className="text-lg font-semibold text-foreground mb-4">What credits buy</h2>
          <ul className="divide-y divide-border">
            {COSTS.map((c) => (
              <li key={c.label} className="flex items-center justify-between py-2 text-sm">
                <span className="text-foreground">{c.label}</span>
                <span className="font-semibold tabular-nums">
                  {c.credits} credit{c.credits === 1 ? "" : "s"}
                </span>
              </li>
            ))}
          </ul>
          <p className="text-xs text-muted-foreground mt-4">
            If a tool fails to generate, the credits are returned automatically. Saved career plans and downloads are
            free to open again.
          </p>
        </div>

        <p className="text-center text-sm text-muted-foreground mt-10">
          Need Goke for your organization?{" "}
          <a href="/partners" className="text-accent font-medium hover:underline">
            Talk to us about Goke Partners →
          </a>
        </p>
      </div>
    </div>
  );
}
