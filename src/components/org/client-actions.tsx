"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Archive, ArrowRightLeft, Loader2, Pencil, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ResumeUploadDropzone } from "@/components/shared/resume-upload-dropzone";
import { reassignOrgClient, setOrgClientStatus, uploadOrgClientResume } from "@/app/actions/clients";
import type { AdminWithLoad } from "@/lib/org/clients";

interface ActionsProps {
  clientId: string;
  clientName: string;
  slug: string;
  status: "active" | "archived";
  assignedAdminId: string;
  /** Present for owners / platform admins */
  admins?: AdminWithLoad[];
  clientLimit: number;
}

export function ClientActions({ clientId, clientName, slug, status, assignedAdminId, admins, clientLimit }: ActionsProps) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [reassignOpen, setReassignOpen] = useState(false);

  const changeStatus = (next: "active" | "archived") =>
    startTransition(async () => {
      const result = await setOrgClientStatus(clientId, next);
      if (!result.ok) return void toast.error(result.error);
      toast.success(next === "archived" ? `${clientName} archived` : `${clientName} reactivated`);
      setConfirmArchive(false);
      router.refresh();
    });

  return (
    <div className="flex flex-wrap gap-2">
      <ButtonLink href={`/org/${slug}/clients/${clientId}/edit`} variant="outline" size="sm">
        <Pencil size={14} className="mr-1.5" />
        Edit
      </ButtonLink>
      {admins && (
        <Button variant="outline" size="sm" onClick={() => setReassignOpen(true)}>
          <ArrowRightLeft size={14} className="mr-1.5" />
          Reassign
        </Button>
      )}
      {status === "active" ? (
        <Button variant="outline" size="sm" onClick={() => setConfirmArchive(true)}>
          <Archive size={14} className="mr-1.5" />
          Archive
        </Button>
      ) : (
        <Button variant="outline" size="sm" onClick={() => changeStatus("active")} disabled={pending}>
          {pending ? <Loader2 size={14} className="mr-1.5 animate-spin" /> : <RotateCcw size={14} className="mr-1.5" />}
          Reactivate
        </Button>
      )}

      <Dialog open={confirmArchive} onOpenChange={setConfirmArchive}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Archive {clientName}?</DialogTitle>
            <DialogDescription>
              This frees up one of the {clientLimit} active client spots. Their profile, resume and results are kept, and
              you can reactivate them later if a spot is free.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmArchive(false)} disabled={pending}>
              Cancel
            </Button>
            <Button onClick={() => changeStatus("archived")} disabled={pending}>
              {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              Archive
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {admins && (
        <ReassignDialog
          open={reassignOpen}
          onOpenChange={setReassignOpen}
          clientId={clientId}
          clientName={clientName}
          status={status}
          currentAdminId={assignedAdminId}
          admins={admins}
          clientLimit={clientLimit}
        />
      )}
    </div>
  );
}

function ReassignDialog({
  open,
  onOpenChange,
  clientId,
  clientName,
  status,
  currentAdminId,
  admins,
  clientLimit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  clientId: string;
  clientName: string;
  status: "active" | "archived";
  currentAdminId: string;
  admins: AdminWithLoad[];
  clientLimit: number;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState("");

  const onConfirm = () =>
    startTransition(async () => {
      const result = await reassignOrgClient(clientId, target);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${clientName} reassigned`);
      onOpenChange(false);
      setTarget("");
      router.refresh();
    });

  const options = admins.filter((a) => a.userId !== currentAdminId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Reassign {clientName}</DialogTitle>
          <DialogDescription>
            The new admin will see this client and all their results. The current admin will lose access.
          </DialogDescription>
        </DialogHeader>
        {options.length === 0 ? (
          <p className="text-sm text-muted-foreground">There are no other admins to reassign to.</p>
        ) : (
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
            aria-label="New admin"
          >
            <option value="" disabled>
              Choose an admin…
            </option>
            {options.map((a) => {
              const full = status === "active" && a.activeClients >= clientLimit;
              return (
                <option key={a.userId} value={a.userId} disabled={full}>
                  {a.name} ({a.activeClients}/{clientLimit}){full ? " · full" : ""}
                </option>
              );
            })}
          </select>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button onClick={onConfirm} disabled={pending || !target}>
            {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Reassign
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function ClientResumeUpload({
  clientId,
  existingFileName,
  existingUploadedAt,
}: {
  clientId: string;
  existingFileName: string | null;
  existingUploadedAt: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onUpload = async (file: File) => {
    const fd = new FormData();
    fd.set("resume", file);
    startTransition(async () => {
      const result = await uploadOrgClientResume(clientId, fd);
      if (!result.ok) return void toast.error(result.error);
      toast.success("Resume saved");
      router.refresh();
    });
  };

  return (
    <ResumeUploadDropzone
      existingFileName={existingFileName}
      existingUploadedAt={existingUploadedAt}
      onUpload={onUpload}
      uploading={pending}
      prompt={existingFileName ? "Replace resume" : "Upload the client's resume"}
    />
  );
}
