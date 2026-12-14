import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { getAdminsWithLoad } from "@/lib/org/clients";
import { ClientImport } from "@/components/org/client-import";

export const metadata: Metadata = { title: "Import clients" };

export default async function ImportClientsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  const isManager = canManageMembers(access);
  if (!isOrgWritable(access) || (!isManager && access.role !== "admin")) notFound();

  const admins = isManager ? await getAdminsWithLoad(access.org.id) : null;

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <Link
        href={`/org/${slug}/clients`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} />
        Clients
      </Link>
      <div>
        <h1 className="text-2xl font-bold">Import clients</h1>
        <p className="text-muted-foreground mt-1">
          Add many clients at once from a spreadsheet. You&apos;ll see every row before anything is saved.
        </p>
      </div>
      {isManager && admins?.length === 0 ? (
        <p className="text-sm text-muted-foreground">Invite an admin first. Clients are always assigned to an admin.</p>
      ) : (
        <ClientImport orgId={access.org.id} slug={slug} admins={admins} defaultAdminId={access.role === "admin" ? access.userId : undefined} clientLimit={access.org.clients_per_admin_limit} />
      )}
    </div>
  );
}
