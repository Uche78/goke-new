"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Check, Copy, Link2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { createIntakeLink, revokeIntakeLink } from "@/app/actions/intake";

interface Props {
  orgId: string;
  /** Owners and platform admins pick the admin; null for admins */
  admins: { userId: string; name: string; activeClients: number }[] | null;
  clientLimit: number;
  /** Pre-selected admin (a full-access admin defaults to themselves) */
  defaultAdminId?: string;
  ttlOptions: readonly number[];
  defaultTtl: number;
}

export function CreateIntakeLink({ orgId, admins, clientLimit, defaultAdminId, ttlOptions, defaultTtl }: Props) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [ttl, setTtl] = useState(String(defaultTtl));
  const [adminId, setAdminId] = useState(defaultAdminId ?? "");
  const [created, setCreated] = useState<{ url: string; emailed: boolean | null; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [pending, startTransition] = useTransition();

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const result = await createIntakeLink(orgId, {
        recipientName: name,
        recipientEmail: email,
        expiresInDays: Number(ttl),
        adminId: admins ? adminId : undefined,
      });
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      setCreated({ ...result.data, email });
      setCopied(false);
      setName("");
      setEmail("");
      router.refresh();
    });
  };

  const copy = async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      toast.error("Couldn't copy. Select the link and copy it by hand.");
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Create an intake link</CardTitle>
        <p className="text-sm text-muted-foreground">
          Send it to someone you want to work with. They fill in their details and upload a resume, with no account
          needed, and appear in {admins ? "that admin's" : "your"} client list. Each link works once.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        <form onSubmit={submit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="intakeName">Their name (optional)</Label>
              <Input id="intakeName" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="intakeEmail">Their email (optional)</Label>
              <Input
                id="intakeEmail"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={200}
                placeholder="We'll email them the link"
              />
            </div>
            {admins && (
              <div className="space-y-2">
                <Label htmlFor="intakeAdmin">Admin they&apos;ll belong to</Label>
                <select
                  id="intakeAdmin"
                  value={adminId}
                  onChange={(e) => setAdminId(e.target.value)}
                  className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
                >
                  <option value="">Select an admin…</option>
                  {admins.map((a) => (
                    <option key={a.userId} value={a.userId} disabled={a.activeClients >= clientLimit}>
                      {a.name} ({a.activeClients}/{clientLimit}){a.activeClients >= clientLimit ? " · full" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="intakeTtl">Link expires after</Label>
              <select
                id="intakeTtl"
                value={ttl}
                onChange={(e) => setTtl(e.target.value)}
                className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
              >
                {ttlOptions.map((d) => (
                  <option key={d} value={d}>
                    {d} days
                  </option>
                ))}
              </select>
            </div>
          </div>
          <Button type="submit" disabled={pending || (!!admins && !adminId)}>
            {pending ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <Link2 size={14} className="mr-1.5" />}
            {email ? "Create and email link" : "Create link"}
          </Button>
        </form>

        {created && (
          <div className="space-y-2 rounded-xl border border-accent/40 bg-accent/5 p-4 text-sm">
            <p className="font-medium">
              {created.emailed
                ? `Link created and emailed to ${created.email}.`
                : created.emailed === false
                  ? "Link created, but the email couldn't be sent. Copy the link and send it yourself."
                  : "Link created. Copy it and send it to them."}
            </p>
            <div className="flex items-center gap-2">
              <Input readOnly value={created.url} onFocus={(e) => e.target.select()} className="font-mono text-xs" />
              <Button type="button" variant="outline" size="sm" onClick={() => copy(created.url)}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              For security, the full link is only shown now. If you lose it, cancel it and create a new one.
            </p>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

export function RevokeIntakeButton({ linkId }: { linkId: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return (
    <Button
      variant="ghost"
      size="sm"
      disabled={pending}
      onClick={() => {
        if (!window.confirm("Cancel this link? It will stop working straight away.")) return;
        startTransition(async () => {
          const result = await revokeIntakeLink(linkId);
          if (!result.ok) toast.error(result.error);
          else router.refresh();
        });
      }}
    >
      {pending ? <Loader2 size={14} className="animate-spin" /> : "Cancel"}
    </Button>
  );
}
