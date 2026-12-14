"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { formatDistanceToNow } from "date-fns";
import { toast } from "sonner";
import { Check, Copy, Loader2, Mail, RotateCw, Trash2, UserPlus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  inviteMember,
  removeMember,
  resendInvite,
  revokeInvite,
  setMemberFullAccess,
  type InviteResult,
} from "@/app/actions/org-members";
import type { InviteRow, MemberRow } from "@/lib/org/members";
import type { OrgRole } from "@/types/database";

const ROLE_LABELS: Record<OrgRole, string> = { owner: "Owner", admin: "Admin" };

interface Props {
  orgId: string;
  members: MemberRow[];
  invites: InviteRow[];
  seatLimit: number;
  adminCount: number;
  pendingAdminInvites: number;
  currentUserId: string;
  /** Platform admins can invite and remove owners */
  isPlatformAdmin: boolean;
  /** Owners and platform admins can give one admin full access */
  canGrantFullAccess: boolean;
  /** False when the org is suspended (and the viewer isn't a platform admin) */
  writable: boolean;
}

export function MembersPanel(props: Props) {
  const { orgId, members, invites, seatLimit, adminCount, pendingAdminInvites, currentUserId, isPlatformAdmin, canGrantFullAccess, writable } = props;
  const router = useRouter();
  const [inviteOpen, setInviteOpen] = useState(false);
  const [linkResult, setLinkResult] = useState<{ email: string; url: string; emailSent: boolean } | null>(null);
  const [removing, setRemoving] = useState<MemberRow | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  const seatsFull = adminCount + pendingAdminInvites >= seatLimit;

  const handleInviteResult = (email: string, result: InviteResult) => {
    if (!result.ok) {
      toast.error(result.error);
      return false;
    }
    setLinkResult({ email, url: result.data.inviteUrl, emailSent: result.data.emailSent });
    router.refresh();
    return true;
  };

  const onResend = (invite: InviteRow) => {
    setBusyId(invite.id);
    startTransition(async () => {
      handleInviteResult(invite.email, await resendInvite(invite.id));
      setBusyId(null);
    });
  };

  const onRevoke = (invite: InviteRow) => {
    setBusyId(invite.id);
    startTransition(async () => {
      const result = await revokeInvite(invite.id);
      if (!result.ok) toast.error(result.error);
      else {
        toast.success(`Invite to ${invite.email} revoked`);
        router.refresh();
      }
      setBusyId(null);
    });
  };

  const canRemove = (m: MemberRow) =>
    writable &&
    (isPlatformAdmin || (m.role === "admin" && m.userId !== currentUserId && (!m.fullAccess || canGrantFullAccess)));

  const fullAccessHolder = members.find((m) => m.fullAccess);

  const onToggleFullAccess = (m: MemberRow, next: boolean) => {
    const name = m.name ?? m.email ?? "this admin";
    const message = next
      ? `Give ${name} full access?\n\nThey'll see all clients and admins, can invite and remove admins, reassign clients, view usage and change the organization's name, logo and colour. You can turn this off at any time.`
      : `Turn off full access for ${name}?\n\nThey'll only see their own clients again.`;
    if (!window.confirm(message)) return;
    setBusyId(m.id);
    startTransition(async () => {
      const result = await setMemberFullAccess(m.id, next);
      if (!result.ok) toast.error(result.error);
      else {
        toast.success(next ? `${name} now has full access` : `Full access turned off for ${name}`);
        router.refresh();
      }
      setBusyId(null);
    });
  };

  const canActOnInvite = (i: InviteRow) => writable && (isPlatformAdmin || i.role === "admin");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm text-muted-foreground">Admin seats</p>
          <p className="text-2xl font-semibold">
            {adminCount} <span className="text-muted-foreground text-base font-normal">/ {seatLimit} used</span>
          </p>
          {pendingAdminInvites > 0 && (
            <p className="text-xs text-muted-foreground mt-0.5">
              {pendingAdminInvites} pending invite{pendingAdminInvites === 1 ? "" : "s"} also hold a seat
            </p>
          )}
        </div>
        {writable && (
          <Button onClick={() => setInviteOpen(true)} disabled={seatsFull && !isPlatformAdmin}>
            <UserPlus size={16} className="mr-2" />
            Invite {isPlatformAdmin ? "member" : "admin"}
          </Button>
        )}
      </div>

      {seatsFull && writable && (
        <p className="text-sm text-muted-foreground rounded-lg border border-border bg-muted/40 px-3 py-2">
          All admin seats are in use. Remove an admin or revoke a pending invite to invite someone new.
        </p>
      )}

      {/* Members */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Members</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {members.length === 0 ? (
            <p className="px-6 pb-6 text-sm text-muted-foreground">No members yet. Send an invite to get started.</p>
          ) : (
            <ul className="divide-y divide-border">
              {members.map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-4 px-6 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium truncate">{m.name ?? m.email ?? "Unknown user"}</p>
                      <Badge variant={m.role === "owner" ? "default" : "secondary"}>{ROLE_LABELS[m.role]}</Badge>
                      {m.fullAccess && <Badge variant="outline">Full access</Badge>}
                      {m.userId === currentUserId && <Badge variant="outline">You</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {m.name && m.email ? `${m.email} · ` : ""}
                      {m.role === "admin" ? `${m.activeClients} active client${m.activeClients === 1 ? "" : "s"} · ` : ""}
                      joined {formatDistanceToNow(new Date(m.joinedAt), { addSuffix: true })}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                  {canGrantFullAccess && writable && m.role === "admin" && (
                    <label
                      className="flex items-center gap-2 text-sm text-muted-foreground"
                      title={
                        fullAccessHolder && fullAccessHolder.id !== m.id
                          ? "Only one admin can have full access. Turn it off for the current admin first."
                          : "Sees all clients and admins, like the owner"
                      }
                    >
                      {busyId === m.id ? (
                        <Loader2 size={14} className="animate-spin" />
                      ) : (
                        <input
                          type="checkbox"
                          checked={m.fullAccess}
                          disabled={busyId !== null || (!!fullAccessHolder && fullAccessHolder.id !== m.id)}
                          onChange={(e) => onToggleFullAccess(m, e.target.checked)}
                          className="h-4 w-4 accent-[var(--accent)] disabled:opacity-50"
                        />
                      )}
                      Full access
                    </label>
                  )}
                  {canRemove(m) && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setRemoving(m)}
                      className="text-muted-foreground hover:text-destructive"
                    >
                      <Trash2 size={14} className="mr-1.5" />
                      Remove
                    </Button>
                  )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      {/* Pending invites */}
      {invites.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Pending invites</CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <ul className="divide-y divide-border">
              {invites.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-4 px-6 py-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="font-medium truncate">{i.name ?? i.email}</p>
                      <Badge variant="secondary">{ROLE_LABELS[i.role]}</Badge>
                      {i.expired && <Badge variant="destructive">Expired</Badge>}
                    </div>
                    <p className="text-xs text-muted-foreground truncate">
                      {i.name ? `${i.email} · ` : ""}
                      {i.expired
                        ? `expired ${formatDistanceToNow(new Date(i.expiresAt), { addSuffix: true })}`
                        : `expires ${formatDistanceToNow(new Date(i.expiresAt), { addSuffix: true })}`}
                    </p>
                  </div>
                  {canActOnInvite(i) && (
                    <div className="flex items-center gap-1 shrink-0">
                      <Button variant="ghost" size="sm" onClick={() => onResend(i)} disabled={busyId === i.id}>
                        {busyId === i.id ? <Loader2 size={14} className="animate-spin" /> : <RotateCw size={14} />}
                        <span className="ml-1.5 hidden sm:inline">Resend</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => onRevoke(i)}
                        disabled={busyId === i.id}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <X size={14} />
                        <span className="ml-1.5 hidden sm:inline">Revoke</span>
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <InviteDialog
        open={inviteOpen}
        onOpenChange={setInviteOpen}
        orgId={orgId}
        allowOwnerRole={isPlatformAdmin}
        onResult={(email, result) => {
          if (handleInviteResult(email, result)) setInviteOpen(false);
        }}
      />

      <InviteLinkDialog result={linkResult} onClose={() => setLinkResult(null)} />

      <RemoveMemberDialog member={removing} onClose={() => setRemoving(null)} onRemoved={() => router.refresh()} />
    </div>
  );
}

// ─── Invite form ──────────────────────────────────────────────────────────────

function InviteDialog({
  open,
  onOpenChange,
  orgId,
  allowOwnerRole,
  onResult,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orgId: string;
  allowOwnerRole: boolean;
  onResult: (email: string, result: InviteResult) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [role, setRole] = useState<OrgRole>("admin");

  const onSubmit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email") ?? "");
    startTransition(async () => {
      const result = await inviteMember(orgId, {
        email,
        firstName: String(form.get("firstName") ?? ""),
        lastName: String(form.get("lastName") ?? ""),
        role,
      });
      onResult(email, result);
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Invite {allowOwnerRole ? "a member" : "an admin"}</DialogTitle>
          <DialogDescription>They&apos;ll get an email with a link to join. The link expires in 7 days.</DialogDescription>
        </DialogHeader>
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-2">
              <Label htmlFor="invite-first">First name</Label>
              <Input id="invite-first" name="firstName" autoComplete="off" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="invite-last">Last name</Label>
              <Input id="invite-last" name="lastName" autoComplete="off" />
            </div>
          </div>
          <div className="space-y-2">
            <Label htmlFor="invite-email">Email</Label>
            <Input id="invite-email" name="email" type="email" required autoComplete="off" />
          </div>
          {allowOwnerRole && (
            <div className="space-y-2">
              <Label>Role</Label>
              <div className="grid grid-cols-2 gap-2">
                {(["admin", "owner"] as const).map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    className={`rounded-lg border px-3 py-2 text-left text-sm transition-colors ${
                      role === r ? "border-accent bg-accent/10" : "border-border hover:bg-muted"
                    }`}
                  >
                    <span className="font-medium">{ROLE_LABELS[r]}</span>
                    <span className="block text-xs text-muted-foreground">
                      {r === "owner" ? "Manages admins, sees all clients" : "Manages up to their client limit"}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
          <DialogFooter>
            <Button type="submit" disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Send invite
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ─── Invite link (shown after invite/resend) ──────────────────────────────────

function InviteLinkDialog({
  result,
  onClose,
}: {
  result: { email: string; url: string; emailSent: boolean } | null;
  onClose: () => void;
}) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!result) return;
    await navigator.clipboard.writeText(result.url);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <Dialog open={!!result} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Mail size={18} className="text-accent" />
            {result?.emailSent ? "Invite sent" : "Invite created"}
          </DialogTitle>
          <DialogDescription>
            {result?.emailSent
              ? `We emailed an invite to ${result.email}. You can also share this link directly:`
              : `We couldn't send the email to ${result?.email}. Share this link with them directly:`}
          </DialogDescription>
        </DialogHeader>
        <div className="flex gap-2">
          <Input readOnly value={result?.url ?? ""} onFocus={(e) => e.currentTarget.select()} className="font-mono text-xs" />
          <Button variant="outline" onClick={copy} aria-label="Copy invite link">
            {copied ? <Check size={16} /> : <Copy size={16} />}
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          For security, this link is only shown now. Use Resend to generate a new one later.
        </p>
      </DialogContent>
    </Dialog>
  );
}

// ─── Remove member ────────────────────────────────────────────────────────────

function RemoveMemberDialog({
  member,
  onClose,
  onRemoved,
}: {
  member: MemberRow | null;
  onClose: () => void;
  onRemoved: () => void;
}) {
  const [pending, startTransition] = useTransition();

  const onConfirm = () =>
    startTransition(async () => {
      if (!member) return;
      const result = await removeMember(member.id);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success(`${member.name ?? member.email} removed`);
      onClose();
      onRemoved();
    });

  return (
    <Dialog open={!!member} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Remove {member?.name ?? member?.email}?</DialogTitle>
          <DialogDescription>
            They&apos;ll lose access to this organization immediately.
            {member && member.activeClients > 0 &&
              ` They have ${member.activeClients} active client${member.activeClients === 1 ? "" : "s"}. Reassign their clients (including archived ones) from the Clients page first.`}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={pending}>
            Cancel
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Remove
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
