import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requirePlatformAdmin } from "@/lib/org/access";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrgSettingsForm } from "@/components/platform/org-settings-form";

export const metadata: Metadata = { title: "New organization" };

export default async function NewOrganizationPage() {
  await requirePlatformAdmin();
  return (
    <div className="max-w-3xl space-y-6">
      <Link href="/platform" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} />
        Organizations
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>New organization</CardTitle>
        </CardHeader>
        <CardContent>
          <OrgSettingsForm />
        </CardContent>
      </Card>
      <p className="text-sm text-muted-foreground">
        After creating it you can upload a logo and invite the organization&apos;s owner and admins.
      </p>
    </div>
  );
}
