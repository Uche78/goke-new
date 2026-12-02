import type { Metadata } from "next";
import Image from "next/image";
import { MailX } from "lucide-react";
import { getSessionUser } from "@/lib/org/access";
import { lookupInvite } from "@/lib/org/invite-lookup";
import { ROLE_LABELS } from "@/lib/org/invites";
import { orgThemeStyle } from "@/lib/org/branding";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button-link";
import { AcceptInviteButton, SwitchAccountButton } from "@/components/org/accept-invite";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const { org } = await lookupInvite(token);
  return {
    title: { absolute: org ? `Join ${org.name} on Goke` : "Accept invitation" },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    ...(org?.logo_url ? { icons: { icon: org.logo_url } } : {}),
  };
}

const INVALID_MESSAGES = {
  invalid: "This invitation link isn't valid. Check you copied the whole link.",
  expired: "This invitation has expired. Ask the person who invited you to send a new one.",
  revoked: "This invitation was cancelled. Ask the person who invited you to send a new one.",
  accepted: "This invitation has already been accepted. Sign in to continue.",
  suspended: "This organization isn't active right now. Contact your organization owner.",
} as const;

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const [lookup, user] = await Promise.all([lookupInvite(token), getSessionUser()]);
  const org = lookup.org;
  const invitePath = `/invite/${token}`;

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-muted/30" style={orgThemeStyle(org?.brand_color ?? null)}>
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-3 text-center">
          {org?.logo_url ? (
            <Image
              src={org.logo_url}
              alt={org.name}
              width={200}
              height={56}
              className="mx-auto h-14 w-auto object-contain"
            />
          ) : org ? (
            <p className="text-xl font-bold text-primary">{org.name}</p>
          ) : (
            <p className="text-xl font-bold text-primary">Goke</p>
          )}

          {lookup.state === "valid" ? (
            <>
              <CardTitle className="text-2xl">You&apos;re invited</CardTitle>
              <CardDescription>
                Join <strong className="text-foreground">{lookup.org.name}</strong> on Goke as{" "}
                <strong className="text-foreground">{ROLE_LABELS[lookup.invite.role]}</strong>.
              </CardDescription>
            </>
          ) : (
            <>
              <MailX size={28} strokeWidth={1.5} className="mx-auto text-accent" />
              <CardTitle className="text-xl">Invitation unavailable</CardTitle>
              <CardDescription>{INVALID_MESSAGES[lookup.state]}</CardDescription>
            </>
          )}
        </CardHeader>

        <CardContent className="space-y-3">
          {lookup.state === "valid" && !user && (
            <>
              <p className="text-sm text-muted-foreground text-center">
                Create an account or sign in with <strong className="text-foreground">{lookup.invite.email}</strong> to accept.
              </p>
              <ButtonLink
                href={`/signup?redirectTo=${encodeURIComponent(invitePath)}&email=${encodeURIComponent(lookup.invite.email)}`}
                className="w-full"
              >
                Create account
              </ButtonLink>
              <ButtonLink
                href={`/login?redirectTo=${encodeURIComponent(invitePath)}&email=${encodeURIComponent(lookup.invite.email)}`}
                variant="outline"
                className="w-full"
              >
                I already have an account
              </ButtonLink>
            </>
          )}

          {lookup.state === "valid" && user && (user.email ?? "").toLowerCase() === lookup.invite.email && (
            <AcceptInviteButton token={token} />
          )}

          {lookup.state === "valid" && user && (user.email ?? "").toLowerCase() !== lookup.invite.email && (
            <>
              <p className="text-sm text-muted-foreground text-center">
                This invitation is for <strong className="text-foreground">{lookup.invite.email}</strong>, but
                you&apos;re signed in as <strong className="text-foreground">{user.email}</strong>.
              </p>
              <SwitchAccountButton
                loginHref={`/login?redirectTo=${encodeURIComponent(invitePath)}&email=${encodeURIComponent(lookup.invite.email)}`}
              />
            </>
          )}

          {lookup.state === "accepted" && (
            <ButtonLink href={user ? "/org" : "/login?redirectTo=%2Forg"} className="w-full">
              {user ? "Go to workspace" : "Sign in"}
            </ButtonLink>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
