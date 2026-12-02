import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { requireOrgAccess } from "@/lib/org/access";
import { clientDisplayName, getClientAccess } from "@/lib/org/clients";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ClientForm } from "@/components/org/client-form";

export const metadata: Metadata = { title: "Edit client" };

export default async function EditClientPage({ params }: { params: Promise<{ slug: string; id: string }> }) {
  const { slug, id } = await params;
  const access = await requireOrgAccess(slug);
  const ca = await getClientAccess(id, access.userId);
  if (!ca || ca.client.organization_id !== access.org.id || !ca.writable) notFound();

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Link
        href={`/org/${slug}/clients/${id}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} />
        {clientDisplayName(ca.client)}
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>Edit client</CardTitle>
        </CardHeader>
        <CardContent>
          <ClientForm orgId={access.org.id} slug={slug} client={ca.client} clientLimit={access.org.clients_per_admin_limit} />
        </CardContent>
      </Card>
    </div>
  );
}
