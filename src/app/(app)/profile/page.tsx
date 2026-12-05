import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { ProfileForm } from "@/components/profile/profile-form";
import { BillingCard } from "@/components/billing/billing-card";
import { hasActivePro } from "@/lib/billing";

export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) notFound();

  const { data: profile } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .single();

  const { data: credits } = await supabase
    .from("user_credits")
    .select("balance")
    .eq("user_id", user.id)
    .maybeSingle();

  const { data: resume } = await supabase
    .from("resumes")
    .select("*")
    .eq("user_id", user.id)
    .order("uploaded_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  return (
    <div className="max-w-2xl mx-auto">
      <div className="mb-8">
        <h1 className="text-2xl font-bold">My Profile</h1>
        <p className="text-muted-foreground mt-1">
          Manage your profile information and resume.
        </p>
      </div>
      <BillingCard
        balance={credits?.balance ?? 0}
        isPro={hasActivePro(profile)}
        subscriptionStatus={profile?.subscription_status ?? null}
        periodEnd={profile?.subscription_current_period_end ?? null}
        cancelAtPeriodEnd={profile?.subscription_cancel_at_period_end ?? false}
        hasBillingAccount={!!profile?.stripe_customer_id}
      />
      <ProfileForm profile={profile} resume={resume} />
    </div>
  );
}
