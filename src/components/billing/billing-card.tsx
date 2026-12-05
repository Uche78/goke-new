import { format } from "date-fns";
import { Crown, Zap } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import { CheckoutButton } from "@/components/billing/checkout-button";
import { ManageSubscriptionButton } from "@/components/billing/manage-subscription-button";

interface Props {
  balance: number;
  isPro: boolean;
  subscriptionStatus: string | null;
  periodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  hasBillingAccount: boolean;
}

/** Plan, balance and billing actions for the profile page. */
export function BillingCard({ balance, isPro, subscriptionStatus, periodEnd, cancelAtPeriodEnd, hasBillingAccount }: Props) {
  const date = periodEnd ? format(new Date(periodEnd), "MMMM d, yyyy") : null;

  let status = "Free plan";
  if (isPro && cancelAtPeriodEnd) status = `Pro until ${date ?? "the end of this period"} — won't renew`;
  else if (isPro && subscriptionStatus === "past_due") status = "Pro — payment failed, Stripe is retrying your card";
  else if (isPro) status = `Pro${date ? ` — renews ${date}` : ""}`;

  return (
    <section className="rounded-2xl border border-border bg-card p-6 mb-8 space-y-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-semibold flex items-center gap-2">
            {isPro ? <Crown size={18} className="text-accent" /> : <Zap size={18} className="text-accent" />}
            Plan &amp; billing
          </h2>
          <p className="text-sm text-muted-foreground mt-1">{status}</p>
        </div>
        <div className="text-right">
          <p className="text-2xl font-bold tabular-nums">{balance}</p>
          <p className="text-xs text-muted-foreground">credits</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        {isPro ? (
          <ManageSubscriptionButton variant="outline">
            {cancelAtPeriodEnd ? "Renew or manage subscription" : "Manage subscription"}
          </ManageSubscriptionButton>
        ) : (
          <CheckoutButton product="pro">Go Pro — $29/month</CheckoutButton>
        )}
        <CheckoutButton product="credit_pack" variant="outline">
          Buy 10 credits — $10
        </CheckoutButton>
        {!isPro && hasBillingAccount && (
          <ManageSubscriptionButton variant="ghost">Billing history</ManageSubscriptionButton>
        )}
        <ButtonLink href="/pricing" variant="ghost">
          See pricing
        </ButtonLink>
      </div>
    </section>
  );
}
