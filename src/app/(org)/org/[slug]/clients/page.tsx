import type { Metadata } from "next";
import Link from "next/link";
import { formatDistanceToNow } from "date-fns";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileUp, Plus, Search, UserRound } from "lucide-react";
import { createAdminClient } from "@/lib/supabase/admin";
import { canManageMembers, isOrgWritable, requireOrgAccess } from "@/lib/org/access";
import { clientDisplayName, getAdminsWithLoad } from "@/lib/org/clients";
import { Card, CardContent } from "@/components/ui/card";
import { ClientsList } from "@/components/org/clients-list";
import { ButtonLink } from "@/components/ui/button-link";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import type { Client } from "@/types/database";

export const metadata: Metadata = { title: "Clients" };

const PAGE_SIZE = 50;

type SearchParams = { status?: string; q?: string; admin?: string; page?: string };

export default async function ClientsPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const access = await requireOrgAccess(slug);
  const { org } = access;
  const isManager = canManageMembers(access);
  const isAdmin = access.role === "admin";

  const status = sp.status === "archived" ? "archived" : "active";
  // Strip characters that have meaning in PostgREST filters
  const q = (sp.q ?? "").replace(/[,()*%\\:"']/g, " ").trim().slice(0, 80);
  const page = Math.max(1, Number(sp.page) || 1);

  // Admins only ever see their own clients; managers can filter by admin
  const adminFilter = isManager ? sp.admin || null : access.userId;

  const db = createAdminClient();
  let query = db
    .from("clients")
    .select("*", { count: "exact" })
    .eq("organization_id", org.id)
    .eq("status", status)
    .order(status === "archived" ? "archived_at" : "created_at", { ascending: false })
    .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1);
  if (adminFilter) query = query.eq("assigned_admin_id", adminFilter);
  if (q) {
    const like = `%${q}%`;
    query = query.or(`first_name.ilike.${like},last_name.ilike.${like},email.ilike.${like},target_role.ilike.${like}`);
  }

  const [{ data: clients, count }, admins, { count: myActive }] = await Promise.all([
    query,
    isManager ? getAdminsWithLoad(org.id) : Promise.resolve([]),
    isAdmin
      ? db
          .from("clients")
          .select("id", { count: "exact", head: true })
          .eq("organization_id", org.id)
          .eq("assigned_admin_id", access.userId)
          .eq("status", "active")
      : Promise.resolve({ count: null }),
  ]);

  const adminName = new Map(admins.map((a) => [a.userId, a.name]));
  const total = count ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const writable = isOrgWritable(access);
  // Full-access admins can still add clients to other admins
  const atLimit = isAdmin && !isManager && (myActive ?? 0) >= org.clients_per_admin_limit;

  const href = (overrides: Partial<SearchParams>) => {
    const next = new URLSearchParams();
    const merged = { status, q: q || undefined, admin: isManager ? sp.admin : undefined, ...overrides };
    for (const [k, v] of Object.entries(merged)) if (v && !(k === "status" && v === "active")) next.set(k, String(v));
    const s = next.toString();
    return `/org/${slug}/clients${s ? `?${s}` : ""}`;
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold">{isManager ? "All clients" : "My clients"}</h1>
          <p className="text-muted-foreground mt-1">
            {isManager
              ? "Every client in your organization, across all admins."
              : "The people you're supporting. Archive a client when you're done working with them."}
          </p>
        </div>
        {writable && (isAdmin || isManager) && (
          <div className="flex flex-wrap gap-2">
            <ButtonLink href={`/org/${slug}/clients/resumes`} variant="outline" size="sm">
              <FileUp size={14} className="mr-1.5" />
              Upload resumes
            </ButtonLink>
            <ButtonLink
              href={`/org/${slug}/clients/import`}
              variant="outline"
              size="sm"
              className={atLimit ? "pointer-events-none opacity-50" : ""}
            >
              <FileSpreadsheet size={14} className="mr-1.5" />
              Import CSV
            </ButtonLink>
            <ButtonLink href={`/org/${slug}/clients/new`} size="sm" className={atLimit ? "pointer-events-none opacity-50" : ""}>
              <Plus size={14} className="mr-1.5" />
              Add client
            </ButtonLink>
          </div>
        )}
      </div>

      {isAdmin && (
        <Card>
          <CardContent className="py-4 space-y-2">
            <div className="flex items-center justify-between text-sm">
              <span className="text-muted-foreground">Active clients</span>
              <span className="font-semibold">
                {myActive ?? 0} / {org.clients_per_admin_limit}
              </span>
            </div>
            <Progress value={Math.min(100, Math.round(((myActive ?? 0) / org.clients_per_admin_limit) * 100))} />
            {atLimit && (
              <p className="text-xs text-muted-foreground">
                You&apos;ve reached your limit. Archive a client you&apos;re no longer working with to add someone new.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      {/* Filters */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="inline-flex rounded-lg border border-border p-0.5">
          {(["active", "archived"] as const).map((s) => (
            <Link
              key={s}
              href={href({ status: s, page: undefined })}
              className={cn(
                "rounded-md px-3 py-1 text-sm capitalize transition-colors",
                status === s ? "bg-accent/10 font-medium" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {s}
            </Link>
          ))}
        </div>

        <form className="flex flex-1 min-w-56 items-center gap-2" action={`/org/${slug}/clients`}>
          {status === "archived" && <input type="hidden" name="status" value="archived" />}
          {isManager && sp.admin && <input type="hidden" name="admin" value={sp.admin} />}
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              name="q"
              defaultValue={q}
              placeholder="Search name, email or role"
              className="h-9 w-full rounded-lg border border-input bg-transparent pl-8 pr-3 text-sm outline-none focus:ring-2 focus:ring-ring/50"
            />
          </div>
        </form>

        {isManager && admins.length > 0 && (
          <form action={`/org/${slug}/clients`} className="flex items-center gap-2">
            {status === "archived" && <input type="hidden" name="status" value="archived" />}
            {q && <input type="hidden" name="q" value={q} />}
            <select
              name="admin"
              defaultValue={sp.admin ?? ""}
              className="h-9 rounded-lg border border-input bg-transparent px-3 text-sm"
              aria-label="Filter by admin"
            >
              <option value="">All admins</option>
              {admins.map((a) => (
                <option key={a.userId} value={a.userId}>
                  {a.name} ({a.activeClients})
                </option>
              ))}
            </select>
            <button type="submit" className="h-9 rounded-lg border border-input px-3 text-sm hover:bg-muted">
              Filter
            </button>
          </form>
        )}
      </div>

      {/* List */}
      {!clients?.length ? (
        <div className="text-center py-16 space-y-3 border border-dashed border-border rounded-xl">
          <UserRound size={28} strokeWidth={1.5} className="mx-auto text-accent" />
          <p className="text-muted-foreground">
            {q
              ? "No clients match your search."
              : status === "archived"
                ? "No archived clients."
                : isAdmin
                  ? `You haven't added any clients to ${org.name} yet. Add them one by one, import a spreadsheet, or send an intake link.`
                  : `${org.name} has no active clients yet.`}
          </p>
          {!q && status === "active" && writable && (isAdmin || isManager) && (
            <ButtonLink href={`/org/${slug}/clients/new`} size="sm">
              Add a client
            </ButtonLink>
          )}
        </div>
      ) : (
        <ClientsList
          key={`${status}-${page}-${sp.admin ?? ""}-${q}`}
          slug={slug}
          orgId={org.id}
          selectable={isManager && writable && admins.length > 0}
          admins={admins}
          clientLimit={org.clients_per_admin_limit}
          rows={(clients as Client[]).map((c) => ({
            id: c.id,
            name: clientDisplayName(c),
            targetRole: c.target_role,
            location: c.current_location,
            adminName: isManager ? (adminName.get(c.assigned_admin_id) ?? "Unknown admin") : null,
            active: c.status === "active",
            when:
              status === "archived" && c.archived_at
                ? `archived ${formatDistanceToNow(new Date(c.archived_at), { addSuffix: true })}`
                : `added ${formatDistanceToNow(new Date(c.created_at), { addSuffix: true })}`,
          }))}
        />
      )}

      {pages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <span className="text-muted-foreground">
            Page {page} of {pages} · {total} clients
          </span>
          <div className="flex gap-2">
            {page > 1 && (
              <ButtonLink href={href({ page: String(page - 1) })} variant="outline" size="sm">
                <ChevronLeft size={14} /> Previous
              </ButtonLink>
            )}
            {page < pages && (
              <ButtonLink href={href({ page: String(page + 1) })} variant="outline" size="sm">
                Next <ChevronRight size={14} />
              </ButtonLink>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
