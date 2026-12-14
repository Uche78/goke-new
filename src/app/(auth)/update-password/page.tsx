import type { Metadata } from "next";
import { TimerOff } from "lucide-react";
import { getSessionUser } from "@/lib/org/access";
import { UpdatePasswordForm } from "@/components/auth/update-password-form";
import { AuthPanel, BackToSignIn } from "@/components/auth/auth-panel";
import { ButtonLink } from "@/components/ui/button-link";

export const metadata: Metadata = {
  title: "Set a New Password",
  description: "Choose a new password for your Goke account",
  robots: { index: false, follow: false },
};

// Reached from the password-reset email: /auth/callback exchanges the link's
// code for a session, then redirects here. Without that session the link has
// expired or was already used, so send the user back to request a new one.
export default async function UpdatePasswordPage() {
  const user = await getSessionUser();

  if (!user) {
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

  return <UpdatePasswordForm email={user.email ?? null} />;
}
