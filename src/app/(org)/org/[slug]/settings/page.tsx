import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { OrgBrandingForm } from "@/components/org/org-branding-form";
import { OrgLogoUploader } from "@/components/platform/org-logo-uploader";

export const metadata: Metadata = { title: "Settings" };

export default async function OrgSettingsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  if (!canManageMembers(access)) notFound();
  const { org } = access;
  const writable = isOrgWritable(access);

  const limits: [string, string][] = [
    ["Admin seats", org.admin_seat_limit.toLocaleString()],
    ["Active clients per admin", org.clients_per_admin_limit.toLocaleString()],
    ["Monthly credits", org.monthly_credit_allowance.toLocaleString()],
    ["Workspace address", `/org/${org.slug}`],
  ];

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="text-muted-foreground mt-1">How {org.name} appears to your team and the people you support.</p>
      </div>

      {!writable && (
        <p className="text-sm text-muted-foreground">This organization is suspended, so settings can&apos;t be changed.</p>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Logo</CardTitle>
          <p className="text-sm text-muted-foreground">
            Shown in the sidebar, on intake forms, in emails and as the browser tab icon. PNG, JPG or WebP, up to 1 MB. A
            wide logo on a transparent background works best.
          </p>
        </CardHeader>
        <CardContent>
          {writable ? (
            <OrgLogoUploader orgId={org.id} orgName={org.name} logoUrl={org.logo_url} />
          ) : (
            <p className="text-sm text-muted-foreground">{org.logo_url ? "Logo set." : "No logo."}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Name and colour</CardTitle>
        </CardHeader>
        <CardContent>
          {writable ? (
            <OrgBrandingForm orgId={org.id} name={org.name} brandColor={org.brand_color} />
          ) : (
            <p className="text-sm">{org.name}</p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Plan</CardTitle>
          <p className="text-sm text-muted-foreground">Contact Goke to change any of these.</p>
        </CardHeader>
        <CardContent>
          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2 text-sm">
            {limits.map(([label, value]) => (
              <div key={label} className="contents">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="tabular-nums">{value}</dd>
              </div>
            ))}
          </dl>
        </CardContent>
      </Card>
    </div>
  );
}
