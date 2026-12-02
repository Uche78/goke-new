"use client";

import { useRef, useTransition } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { ImageIcon, Loader2, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { removeOrgLogo, uploadOrgLogo } from "@/app/actions/platform";

export function OrgLogoUploader({ orgId, orgName, logoUrl }: { orgId: string; orgName: string; logoUrl: string | null }) {
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);
  const [pending, startTransition] = useTransition();

  const onFile = (file: File | undefined) => {
    if (!file) return;
    const form = new FormData();
    form.set("logo", file);
    startTransition(async () => {
      const result = await uploadOrgLogo(orgId, form);
      if (!result.ok) toast.error(result.error);
      else {
        toast.success("Logo updated");
        router.refresh();
      }
      if (inputRef.current) inputRef.current.value = "";
    });
  };

  const onRemove = () =>
    startTransition(async () => {
      const result = await removeOrgLogo(orgId);
      if (!result.ok) toast.error(result.error);
      else {
        toast.success("Logo removed");
        router.refresh();
      }
    });

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div className="flex h-20 w-48 items-center justify-center rounded-lg border border-dashed border-border bg-muted/30 p-2">
        {logoUrl ? (
          <Image src={logoUrl} alt={orgName} width={176} height={64} className="max-h-16 w-auto object-contain" />
        ) : (
          <ImageIcon size={28} strokeWidth={1.5} className="text-muted-foreground" />
        )}
      </div>
      <div className="space-y-2">
        <input
          ref={inputRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={(e) => onFile(e.target.files?.[0])}
        />
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()} disabled={pending}>
            {pending ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Upload size={14} className="mr-1.5" />}
            {logoUrl ? "Replace logo" : "Upload logo"}
          </Button>
          {logoUrl && (
            <Button variant="ghost" size="sm" onClick={onRemove} disabled={pending} className="text-muted-foreground hover:text-destructive">
              <Trash2 size={14} className="mr-1.5" />
              Remove
            </Button>
          )}
        </div>
        <p className="text-xs text-muted-foreground">PNG, JPG or WebP, up to 1 MB. A wide logo works best.</p>
      </div>
    </div>
  );
}
