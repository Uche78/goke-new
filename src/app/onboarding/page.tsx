import type { Metadata } from "next";
import { OnboardingWizard } from "@/components/onboarding/onboarding-wizard";
import { safePostOnboardingPath } from "@/lib/safe-redirect";

export const metadata: Metadata = {
  title: "Welcome to Goke",
  description: "Complete your profile to get started",
};

export default async function OnboardingPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;
  const destination = safePostOnboardingPath(typeof next === "string" ? next : null) ?? "/dashboard";

  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-4 bg-gradient-to-b from-primary/5 to-background">
      <div className="w-full max-w-lg">
        <div className="text-center mb-8">
          <h1 className="text-3xl font-bold text-primary mb-2">Welcome to Goke</h1>
          <p className="text-muted-foreground">
            Let&apos;s set up your profile so we can personalize your experience.
          </p>
        </div>
        <OnboardingWizard destination={destination} />
      </div>
    </div>
  );
}
