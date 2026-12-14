import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { KeyRound, MailCheck, TimerOff } from "lucide-react";
import { confirmEmailLink } from "@/app/actions/auth-confirm";
import { confirmKind } from "@/lib/auth/confirm-kind";
import { AuthPanel, BackToSignIn } from "@/components/auth/auth-panel";
import { ButtonLink } from "@/components/ui/button-link";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { SubmitButton } from "./submit-button";

export const metadata: Metadata = {
  title: "Confirm",
  robots: { index: false, follow: false },
  // The URL carries a one-time token: never send it to other sites
  referrer: "no-referrer",
};

type Search = {
  token_hash?: string;
  type?: string;
  next?: string;
  /** The sign-up email passes {{ .RedirectTo }} here; its ?next= is where to go after confirming */
  redirect_to?: string;
  code?: string;
  error?: string;
};

/** Same-site path to continue to, from ?next= or from the ?next= inside ?redirect_to=. */
function nextPath(sp: Search) {
  const direct = safeRedirectPath(sp.next);
  if (direct) return direct;
  if (!sp.redirect_to) return null;
  try {
    return safeRedirectPath(new URL(sp.redirect_to).searchParams.get("next"));
  } catch {
    return null;
  }
}

/**
 * Where password-reset and sign-up confirmation emails land. Opening this
 * page uses nothing up: the token is only verified when the person clicks
 * Continue (see confirmEmailLink). Works on any device, whichever browser
 * the email was requested from.
 */
export default async function ConfirmPage({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const next = nextPath(sp);

  // An email still on the old template (PKCE code): hand it to the old callback
  if (sp.code && !sp.token_hash) {
    const params = new URLSearchParams({ code: sp.code });
    if (next) params.set("next", next);
    redirect(`/auth/callback?${params}`);
  }

  const kind = confirmKind(sp.type ?? "recovery");

  if (sp.error || !sp.token_hash || !kind) {
    if (kind === "email") {
      return (
        <AuthPanel
          icon={TimerOff}
          title="Link expired"
          description="This confirmation link has expired or has already been used. If you've already confirmed your email, just sign in. If not, sign up again with the same email and we'll send a new link."
        >
          <ButtonLink href="/login" className="w-full">
            Sign in
          </ButtonLink>
          <ButtonLink href="/signup" variant="outline" className="w-full">
            Send a new link
          </ButtonLink>
        </AuthPanel>
      );
    }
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

  const form = (
    <form action={confirmEmailLink}>
      <input type="hidden" name="token_hash" value={sp.token_hash} />
      <input type="hidden" name="type" value={kind} />
      {next && <input type="hidden" name="next" value={next} />}
      <SubmitButton />
    </form>
  );

  if (kind === "email") {
    return (
      <AuthPanel
        icon={MailCheck}
        title="Confirm your email"
        description="One last step. Continue to confirm your email and finish creating your Goke account."
      >
        {form}
      </AuthPanel>
    );
  }

  return (
    <AuthPanel
      icon={KeyRound}
      title="Reset your password"
      description="You're almost there. Continue to choose a new password for your Goke account."
    >
      {form}
      <BackToSignIn />
    </AuthPanel>
  );
}
