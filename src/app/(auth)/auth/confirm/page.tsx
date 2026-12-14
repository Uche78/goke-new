import type { Metadata } from "next";
import { KeyRound, TimerOff } from "lucide-react";
import { confirmPasswordReset } from "@/app/actions/auth-confirm";
import { AuthPanel, BackToSignIn } from "@/components/auth/auth-panel";
import { ButtonLink } from "@/components/ui/button-link";
import { SubmitButton } from "./submit-button";

export const metadata: Metadata = {
  title: "Reset your password",
  robots: { index: false, follow: false },
  // The URL carries a one-time token: never send it to other sites
  referrer: "no-referrer",
};

/**
 * Where the password-reset email lands. Opening this page uses nothing up:
 * the token is only verified when the person clicks Continue (see
 * confirmPasswordReset). Works on any device, whichever browser the reset
 * was requested from.
 */
export default async function ConfirmPage({
  searchParams,
}: {
  searchParams: Promise<{ token_hash?: string; type?: string; error?: string }>;
}) {
  const { token_hash: tokenHash, type, error } = await searchParams;

  if (error || !tokenHash || (type && type !== "recovery")) {
    return (
      <AuthPanel
        icon={TimerOff}
        title="Link expired"
        description="This password reset link has expired or has already been used. Reset links work once and expire after an hour."
      >
        <ButtonLink href="/forgot-password" className="w-full">
          Send me a new link
        </ButtonLink>
        <BackToSignIn />
      </AuthPanel>
    );
  }

  return (
    <AuthPanel
      icon={KeyRound}
      title="Reset your password"
      description="You're almost there. Continue to choose a new password for your Goke account."
    >
      <form action={confirmPasswordReset}>
        <input type="hidden" name="token_hash" value={tokenHash} />
        <SubmitButton />
      </form>
      <BackToSignIn />
    </AuthPanel>
  );
}
