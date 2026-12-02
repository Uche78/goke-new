import type { Metadata } from "next";
import Image from "next/image";
import { Clock } from "lucide-react";
import { lookupIntakeLink } from "@/lib/org/intake";
import { orgThemeStyle } from "@/lib/org/branding";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { IntakeForm } from "@/components/org/intake-form";

export async function generateMetadata({ params }: { params: Promise<{ token: string }> }): Promise<Metadata> {
  const { token } = await params;
  const lookup = await lookupIntakeLink(token);
  const org = lookup.state === "invalid" ? null : lookup.org;
  return {
    title: { absolute: org ? `${org.name} · Share your details` : "Share your details" },
    robots: { index: false, follow: false },
    referrer: "no-referrer",
    ...(org?.logo_url ? { icons: { icon: org.logo_url } } : {}),
  };
}

const MESSAGES = {
  invalid: "This link isn't valid. Check you copied the whole link, or ask for a new one.",
  used: "This form has already been filled in. If you need to change something, contact the organization directly.",
  expired: "This link has expired. Ask the organization to send you a new one.",
  revoked: "This link is no longer active. Ask the organization to send you a new one.",
  unavailable: "This organization isn't accepting new clients through this link right now. Please contact them directly.",
} as const;

export default async function IntakePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const lookup = await lookupIntakeLink(token);
  const org = lookup.state === "invalid" ? null : lookup.org;

  return (
    <div className="min-h-screen bg-muted/30 px-4 py-10" style={orgThemeStyle(org?.brand_color ?? null)}>
      <Card className="mx-auto w-full max-w-2xl">
        <CardHeader className="space-y-3 text-center">
          {org?.logo_url ? (
            <Image src={org.logo_url} alt={org.name} width={200} height={56} className="mx-auto h-14 w-auto object-contain" />
          ) : (
            <p className="text-xl font-bold text-primary">{org?.name ?? "Goke"}</p>
          )}
          {lookup.state === "ok" ? (
            <>
              <CardTitle className="text-2xl">
                {lookup.link.recipient_name ? `Welcome, ${lookup.link.recipient_name.split(" ")[0]}` : "Welcome"}
              </CardTitle>
              <CardDescription>
                <strong className="text-foreground">{lookup.org.name}</strong> would like to help with your job search.
                Share a few details and your resume so they can get started. You don&apos;t need an account.
              </CardDescription>
            </>
          ) : (
            <>
              <Clock size={28} strokeWidth={1.5} className="mx-auto text-accent" />
              <CardTitle className="text-xl">This form isn&apos;t available</CardTitle>
              <CardDescription>{MESSAGES[lookup.state]}</CardDescription>
            </>
          )}
        </CardHeader>
        {lookup.state === "ok" && (
          <CardContent>
            <IntakeForm
              token={token}
              orgName={lookup.org.name}
              defaultName={lookup.link.recipient_name}
              defaultEmail={lookup.link.recipient_email}
            />
          </CardContent>
        )}
      </Card>
      <p className="mt-6 text-center text-xs text-muted-foreground">Powered by Goke</p>
    </div>
  );
}
