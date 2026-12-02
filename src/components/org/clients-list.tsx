"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ChevronRight, Loader2, MapPin, X } from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { bulkReassignOrgClients } from "@/app/actions/clients";
import { cn } from "@/lib/utils";

export interface ClientListRow {
  id: string;
  name: string;
  targetRole: string | null;
  location: string | null;
  adminName: string | null;
  /** e.g. "added 3 days ago", computed on the server */
  when: string;
  active: boolean;
}

interface Props {
  slug: string;
  orgId: string;
  rows: ClientListRow[];
  /** Owners and platform admins: rows can be selected and reassigned */
  selectable: boolean;
  admins: { userId: string; name: string; activeClients: number }[];
  clientLimit: number;
}

export function ClientsList({ slug, orgId, rows, selectable, admins, clientLimit }: Props) {
  const router = useRouter();
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [target, setTarget] = useState("");
  const [pending, startTransition] = useTransition();

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));
  const selectedActive = rows.filter((r) => selected.has(r.id) && r.active).length;

  const reassign = () => {
    if (!target) return toast.error("Choose an admin to move them to.");
    startTransition(async () => {
      const result = await bulkReassignOrgClients(orgId, Array.from(selected), target);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      const name = admins.find((a) => a.userId === target)?.name ?? "the admin";
      toast.success(
        result.data.moved === 0
          ? `Those clients were already with ${name}.`
          : `Moved ${result.data.moved} client${result.data.moved === 1 ? "" : "s"} to ${name}.`
      );
      setSelected(new Set());
      setTarget("");
      router.refresh();
    });
  };

  return (
    <div className="space-y-2">
      {selectable && (
        <label className="flex w-fit items-center gap-2 px-1 text-sm text-muted-foreground">
          <input type="checkbox" checked={allSelected} onChange={toggleAll} className="h-4 w-4 accent-[var(--accent)]" />
          Select all on this page
        </label>
      )}

      {rows.map((c) => (
        <div key={c.id} className="flex items-center gap-3">
          {selectable && (
            <input
              type="checkbox"
              checked={selected.has(c.id)}
              onChange={() => toggle(c.id)}
              aria-label={`Select ${c.name}`}
              className="h-4 w-4 shrink-0 accent-[var(--accent)]"
            />
          )}
          <Link href={`/org/${slug}/clients/${c.id}`} className="block min-w-0 flex-1">
            <Card
              className={cn(
                "transition-shadow hover:border-accent/40 hover:shadow-md",
                selected.has(c.id) && "border-accent/60"
              )}
            >
              <CardContent className="flex items-center justify-between gap-4 py-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="truncate font-medium">{c.name}</p>
                    {c.targetRole && <Badge variant="secondary">{c.targetRole}</Badge>}
                  </div>
                  <p className="flex items-center gap-1 truncate text-xs text-muted-foreground">
                    {c.location && (
                      <>
                        <MapPin size={11} />
                        {c.location} ·{" "}
                      </>
                    )}
                    {c.adminName !== null && <>{c.adminName} · </>}
                    {c.when}
                  </p>
                </div>
                <ChevronRight size={16} className="shrink-0 text-muted-foreground" />
              </CardContent>
            </Card>
          </Link>
        </div>
      ))}

      {selectable && selected.size > 0 && (
        <div className="sticky bottom-4 z-10 mt-4 flex flex-wrap items-center gap-3 rounded-xl border border-border bg-background p-3 shadow-lg">
          <span className="text-sm font-medium">
            {selected.size} selected
            {selectedActive !== selected.size && (
              <span className="font-normal text-muted-foreground"> ({selectedActive} active)</span>
            )}
          </span>
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            disabled={pending}
            className="h-9 rounded-lg border border-input bg-transparent px-3 text-sm"
            aria-label="Move to admin"
          >
            <option value="">Move to…</option>
            {admins.map((a) => (
              <option key={a.userId} value={a.userId}>
                {a.name} ({a.activeClients}/{clientLimit})
              </option>
            ))}
          </select>
          <Button size="sm" onClick={reassign} disabled={pending || !target}>
            {pending && <Loader2 size={14} className="mr-1.5 animate-spin" />}
            Reassign
          </Button>
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            className="ml-auto text-muted-foreground hover:text-foreground"
            aria-label="Clear selection"
          >
            <X size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
