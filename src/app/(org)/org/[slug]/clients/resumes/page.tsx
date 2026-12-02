import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { clientDisplayName } from "@/lib/org/clients";
import { BulkResumeUpload, type ResumeTarget } from "@/components/org/bulk-resume-upload";

export const metadata: Metadata = { title: "Upload resumes" };

export default async function BulkResumesPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const access = await requireOrgAccess(slug);
  const isManager = canManageMembers(access);
  if (!isOrgWritable(access) || (!isManager && access.role !== "admin")) notFound();

  const db = createAdminClient();
  let query = db
    .from("clients")
    .select("id, first_name, last_name, email")
    .eq("organization_id", access.org.id)
    .eq("status", "active")
    .order("first_name");
  if (!isManager) query = query.eq("assigned_admin_id", access.userId);
  const { data: clients } = await query;

  const ids = (clients ?? []).map((c) => c.id);
  const withResume = new Set<string>();
  for (let i = 0; i < ids.length; i += 200) {
    const { data } = await db.from("resumes").select("client_id").in("client_id", ids.slice(i, i + 200));
    for (const r of data ?? []) if (r.client_id) withResume.add(r.client_id);
  }

  const targets: ResumeTarget[] = (clients ?? []).map((c) => ({
    id: c.id,
    name: clientDisplayName(c),
    email: c.email,
    hasResume: withResume.has(c.id),
  }));
  const missing = targets.filter((t) => !t.hasResume).length;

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
        <h1 className="text-2xl font-bold">Upload resumes</h1>
        <p className="text-muted-foreground mt-1">
          Add resumes for many {isManager ? "" : "of your "}active clients at once. Each file is matched to a client by its
          name; check the matches before uploading.
          {targets.length > 0 && (
            <>
              {" "}
              {missing} of {targets.length} active client{targets.length === 1 ? "" : "s"} {missing === 1 ? "has" : "have"} no
              resume yet.
            </>
          )}
        </p>
      </div>
      {targets.length === 0 ? (
        <p className="text-sm text-muted-foreground">There are no active clients to upload resumes for.</p>
      ) : (
        <BulkResumeUpload clients={targets} />
      )}
    </div>
  );
}
