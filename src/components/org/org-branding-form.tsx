"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { updateOrgBranding } from "@/app/actions/platform";
import { readableForeground } from "@/lib/org/branding";

const HEX = /^#[0-9a-fA-F]{6}$/;

export function OrgBrandingForm({ orgId, name, brandColor }: { orgId: string; name: string; brandColor: string | null }) {
  const router = useRouter();
  const [orgName, setOrgName] = useState(name);
  const [color, setColor] = useState(brandColor ?? "");
  const [pending, startTransition] = useTransition();
  const validColor = HEX.test(color);

  const save = (e: React.FormEvent) => {
    e.preventDefault();
    if (color && !validColor) return toast.error("Use a hex colour like #2a5144, or leave it empty.");
    startTransition(async () => {
      const result = await updateOrgBranding(orgId, { name: orgName, brandColor: color || null });
      if (!result.ok) toast.error(result.error);
      else {
        toast.success("Saved");
        router.refresh();
      }
    });
  };

  return (
    <form onSubmit={save} className="space-y-5">
      <div className="space-y-2">
        <Label htmlFor="orgName">Organization name</Label>
        <Input id="orgName" value={orgName} onChange={(e) => setOrgName(e.target.value)} maxLength={120} required />
        <p className="text-xs text-muted-foreground">Shown in the workspace, on intake forms and in emails.</p>
      </div>

      <div className="space-y-2">
        <Label htmlFor="brandColor">Brand colour</Label>
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="color"
            value={validColor ? color : "#2a5144"}
            onChange={(e) => setColor(e.target.value)}
            className="h-9 w-12 cursor-pointer rounded border border-input bg-transparent"
            aria-label="Pick a colour"
          />
          <Input
            id="brandColor"
            value={color}
            onChange={(e) => setColor(e.target.value.trim())}
            placeholder="#2a5144"
            className="w-32 font-mono"
            maxLength={7}
          />
          {color && (
            <button type="button" onClick={() => setColor("")} className="text-sm text-muted-foreground hover:text-foreground">
              Use Goke default
            </button>
          )}
          {validColor && (
            <span
              className="rounded-lg px-3 py-1.5 text-sm font-medium"
              style={{ background: color, color: readableForeground(color) }}
            >
              Button preview
            </span>
          )}
        </div>
        <p className="text-xs text-muted-foreground">Used for buttons and highlights. Text colour is picked automatically for contrast.</p>
      </div>

      <Button type="submit" disabled={pending}>
        {pending && <Loader2 size={14} className="mr-1.5 animate-spin" />}
        Save changes
      </Button>
    </form>
  );
}
