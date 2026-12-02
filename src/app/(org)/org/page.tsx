import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Building2, ChevronRight } from "lucide-react";
import { getUserMemberships, isPlatformAdmin, requireUser } from "@/lib/org/access";
import { Card, CardContent } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button-link";

export const metadata: Metadata = { title: "Organizations", robots: { index: false, follow: false } };

/** Entry point: sends members to their org, or lets them pick when they belong to several. */
export default async function OrgIndexPage() {
  const user = await requireUser("/org");
  const memberships = await getUserMemberships(user.id);

  if (memberships.length === 1) redirect(`/org/${memberships[0].org.slug}`);
  if (memberships.length === 0) {
    if (await isPlatformAdmin(user.id)) redirect("/platform");
    return (
      <div className="min-h-screen flex items-center justify-center p-4">
        <div className="text-center space-y-4 max-w-sm">
          <Building2 size={28} strokeWidth={1.5} className="mx-auto text-accent" />
          <h1 className="text-xl font-semibold">You&apos;re not part of an organization</h1>
          <p className="text-sm text-muted-foreground">
            If you were invited, open the link in your invitation email.
          </p>
          <ButtonLink href="/dashboard" variant="outline">
            Go to my dashboard
          </ButtonLink>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md space-y-4">
        <h1 className="text-xl font-semibold text-center">Choose an organization</h1>
        {memberships.map(({ org, role }) => (
          <Link key={org.id} href={`/org/${org.slug}`} className="block">
            <Card className="hover:shadow-md transition-shadow hover:border-accent/40">
              <CardContent className="flex items-center justify-between gap-4 py-4">
                <div className="flex min-w-0 items-center gap-3">
                  {org.logo_url ? (
                    <Image src={org.logo_url} alt="" width={80} height={32} className="h-8 w-auto max-w-20 object-contain" />
                  ) : (
                    <Building2 size={20} strokeWidth={1.5} className="shrink-0 text-accent" />
                  )}
                  <div className="min-w-0">
                  <p className="truncate font-medium">{org.name}</p>
                  <p className="text-xs text-muted-foreground capitalize">{role}</p>
                  </div>
                </div>
                <ChevronRight size={16} className="text-muted-foreground" />
              </CardContent>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
