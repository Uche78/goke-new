import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { getAdminsWithLoad } from "@/lib/org/clients";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ButtonLink } from "@/components/ui/button-link";
import { ClientForm } from "@/components/org/client-form";

export const metadata: Metadata = { title: "Add client" };

export default async function NewClientPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  const { org } = access;
  const isManager = canManageMembers(access);
  if (!isOrgWritable(access) || (!isManager && access.role !== "admin")) notFound();

  // Admins at their limit get a clear message instead of a form that will fail
  if (access.role === "admin" && !isManager) {
    const { count } = await createAdminClient()
      .from("clients")
      .select("id", { count: "exact", head: true })
      .eq("organization_id", org.id)
      .eq("assigned_admin_id", access.userId)
      .eq("status", "active");
    if ((count ?? 0) >= org.clients_per_admin_limit) {
      return (
        <div className="max-w-xl mx-auto text-center space-y-4 py-16">
          <h1 className="text-xl font-semibold">You have {org.clients_per_admin_limit} active clients</h1>
          <p className="text-muted-foreground">
            That&apos;s the limit for each admin. Archive a client you&apos;re no longer working with to free up a spot.
          </p>
          <ButtonLink href={`/org/${slug}/clients`}>Go to my clients</ButtonLink>
        </div>
      );
    }
  }

  const admins = isManager ? await getAdminsWithLoad(org.id) : undefined;

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <Link href={`/org/${slug}/clients`} className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft size={14} />
        Clients
      </Link>
      <Card>
        <CardHeader>
          <CardTitle>Add a client</CardTitle>
        </CardHeader>
        <CardContent>
          <ClientForm orgId={org.id} slug={slug} admins={admins} defaultAdminId={access.role === "admin" ? access.userId : undefined} clientLimit={org.clients_per_admin_limit} />
        </CardContent>
      </Card>
    </div>
  );
}
