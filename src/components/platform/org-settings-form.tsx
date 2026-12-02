"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createOrganization, updateOrganization } from "@/app/actions/platform";
import type { Organization, OrgStatus } from "@/types/database";

const DEFAULT_BRAND = "#2a5144";

const slugify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);

export function OrgSettingsForm({ org }: { org?: Organization }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState(org?.name ?? "");
  const [slug, setSlug] = useState(org?.slug ?? "");
  const [slugTouched, setSlugTouched] = useState(!!org);
  const [useBrand, setUseBrand] = useState(!!org?.brand_color);
  const [brandColor, setBrandColor] = useState(org?.brand_color ?? DEFAULT_BRAND);
  const [seats, setSeats] = useState(String(org?.admin_seat_limit ?? 20));
  const [clientsPerAdmin, setClientsPerAdmin] = useState(String(org?.clients_per_admin_limit ?? 50));
  const [allowance, setAllowance] = useState(String(org?.monthly_credit_allowance ?? 57000));
  const [status, setStatus] = useState<OrgStatus>(org?.status ?? "active");

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const input = {
      name,
      slug,
      brandColor: useBrand ? brandColor : null,
      adminSeatLimit: Number(seats),
      clientsPerAdminLimit: Number(clientsPerAdmin),
      monthlyCreditAllowance: Number(allowance),
    };

    startTransition(async () => {
      if (org) {
        const result = await updateOrganization(org.id, { ...input, status });
        if (!result.ok) return void toast.error(result.error);
        toast.success("Organization saved");
        router.refresh();
      } else {
        const result = await createOrganization(input);
        if (!result.ok) return void toast.error(result.error);
        toast.success("Organization created");
        router.push(`/platform/orgs/${result.data.id}`);
      }
    });
  };

  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Label htmlFor="org-name">Organization name</Label>
          <Input
            id="org-name"
            value={name}
            required
            onChange={(e) => {
              setName(e.target.value);
              if (!slugTouched) setSlug(slugify(e.target.value));
            }}
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="org-slug">Workspace URL</Label>
          <div className="flex items-center rounded-lg border border-input focus-within:ring-2 focus-within:ring-ring/50">
            <span className="pl-3 text-sm text-muted-foreground">/org/</span>
            <input
              id="org-slug"
              value={slug}
              required
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value.toLowerCase());
              }}
              className="flex-1 min-w-0 bg-transparent py-1.5 pr-3 text-sm outline-none"
            />
          </div>
          {org && slug !== org.slug && (
            <p className="text-xs text-muted-foreground">Changing this breaks bookmarks to the old URL.</p>
          )}
        </div>
      </div>

      <div className="space-y-2">
        <Label>Brand colour</Label>
        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={useBrand} onChange={(e) => setUseBrand(e.target.checked)} />
            Use a custom colour
          </label>
          {useBrand && (
            <>
              <input
                type="color"
                value={brandColor}
                onChange={(e) => setBrandColor(e.target.value)}
                className="h-8 w-12 cursor-pointer rounded border border-input bg-transparent"
                aria-label="Brand colour"
              />
              <Input value={brandColor} onChange={(e) => setBrandColor(e.target.value)} className="w-28 font-mono" />
              <span
                className="rounded-md px-3 py-1 text-sm font-medium"
                style={{ background: brandColor, color: "white" }}
              >
                Preview
              </span>
            </>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Used for buttons and highlights in their workspace and emails.</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <NumberField id="org-seats" label="Admin seats" value={seats} onChange={setSeats} min={1} />
        <NumberField id="org-clients" label="Active clients per admin" value={clientsPerAdmin} onChange={setClientsPerAdmin} min={1} />
        <NumberField id="org-credits" label="Monthly credits" value={allowance} onChange={setAllowance} min={0} />
      </div>
      {org && (
        <p className="text-xs text-muted-foreground -mt-2">
          A new monthly allowance applies from the next reset. Use the credits panel to add credits now.
        </p>
      )}

      {org && (
        <div className="space-y-2">
          <Label>Status</Label>
          <div className="flex gap-2">
            {(["active", "suspended"] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatus(s)}
                className={`rounded-lg border px-3 py-1.5 text-sm capitalize transition-colors ${
                  status === s
                    ? s === "suspended"
                      ? "border-destructive bg-destructive/10 text-destructive"
                      : "border-accent bg-accent/10"
                    : "border-border hover:bg-muted"
                }`}
              >
                {s}
              </button>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Suspended organizations can sign in but can&apos;t make changes.</p>
        </div>
      )}

      <Button type="submit" disabled={pending}>
        {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
        {org ? "Save changes" : "Create organization"}
      </Button>
    </form>
  );
}

function NumberField({
  id,
  label,
  value,
  onChange,
  min,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  min: number;
}) {
  return (
    <div className="space-y-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} type="number" inputMode="numeric" min={min} step={1} required value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
