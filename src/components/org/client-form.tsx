"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CountrySelect } from "@/components/shared/country-select";
import { ResumeUploadDropzone } from "@/components/shared/resume-upload-dropzone";
import { createOrgClient, prefillFromResume, updateOrgClient } from "@/app/actions/clients";
import type { AdminWithLoad } from "@/lib/org/clients";
import type { Client } from "@/types/database";

type Fields = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  countryOfOrigin: string;
  currentLocation: string;
  targetRole: string;
  notes: string;
};

const fromClient = (c?: Client): Fields => ({
  firstName: c?.first_name ?? "",
  lastName: c?.last_name ?? "",
  email: c?.email ?? "",
  phone: c?.phone ?? "",
  countryOfOrigin: c?.country_of_origin ?? "",
  currentLocation: c?.current_location ?? "",
  targetRole: c?.target_role ?? "",
  notes: c?.notes ?? "",
});

interface Props {
  orgId: string;
  slug: string;
  /** Present when editing */
  client?: Client;
  /** Owners/platform admins choose the admin; omitted for admins adding their own clients */
  admins?: AdminWithLoad[];
  /** Pre-selected admin (a full-access admin defaults to themselves) */
  defaultAdminId?: string;
  clientLimit: number;
}

export function ClientForm({ orgId, slug, client, admins, defaultAdminId, clientLimit }: Props) {
  const router = useRouter();
  const editing = !!client;
  const [fields, setFields] = useState<Fields>(fromClient(client));
  // Latest values, for the async resume pre-fill (avoids a stale closure)
  const fieldsRef = useRef(fields);
  useEffect(() => {
    fieldsRef.current = fields;
  }, [fields]);
  const [resume, setResume] = useState<File | null>(null);
  const [prefilled, setPrefilled] = useState<string[]>([]);
  const [assignedAdminId, setAssignedAdminId] = useState(defaultAdminId ?? "");
  const [reading, startReading] = useTransition();
  const [saving, startSaving] = useTransition();

  const set = (key: keyof Fields) => (value: string) => {
    setFields((f) => ({ ...f, [key]: value }));
    setPrefilled((p) => p.filter((k) => k !== key));
  };

  const onResume = async (file: File) => {
    setResume(file);
    const fd = new FormData();
    fd.set("resume", file);
    startReading(async () => {
      const result = await prefillFromResume(orgId, fd);
      if (!result.ok) {
        toast.error(result.error);
        setResume(null);
        return;
      }
      if (!result.data) {
        toast.info("Resume attached. We couldn't read details from it, so please fill in the form.");
        return;
      }
      const d = result.data;
      const suggestions: Partial<Fields> = {
        firstName: d.first_name,
        lastName: d.last_name,
        email: d.email,
        phone: d.phone,
        countryOfOrigin: d.country_of_origin,
        currentLocation: d.current_location,
        targetRole: d.target_role,
      };
      // Only fill fields the admin hasn't typed in yet
      const current = fieldsRef.current;
      const next = { ...current };
      const filled: string[] = [];
      for (const [k, v] of Object.entries(suggestions) as [keyof Fields, string][]) {
        if (v && !current[k].trim()) {
          next[k] = v;
          filled.push(k);
        }
      }
      setFields(next);
      setPrefilled(filled);
      if (filled.length) toast.success("Filled in details from the resume. Please check them.");
    });
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.set(k, v);

    startSaving(async () => {
      if (editing) {
        const result = await updateOrgClient(client.id, fd);
        if (!result.ok) return void toast.error(result.error);
        toast.success("Client updated");
        router.push(`/org/${slug}/clients/${client.id}`);
        router.refresh();
        return;
      }

      if (resume) fd.set("resume", resume);
      if (admins) fd.set("assignedAdminId", assignedAdminId);
      const result = await createOrgClient(orgId, fd);
      if (!result.ok) return void toast.error(result.error);
      toast.success(`${fields.firstName} added`);
      router.push(`/org/${slug}/clients/${result.data.id}`);
      router.refresh();
    });
  };

  const hint = (key: keyof Fields) =>
    prefilled.includes(key) ? (
      <span className="inline-flex items-center gap-1 text-xs text-accent">
        <Sparkles size={12} /> From resume
      </span>
    ) : null;

  return (
    <form onSubmit={onSubmit} className="space-y-6">
      {!editing && (
        <div className="space-y-2">
          <Label>Resume (optional)</Label>
          <ResumeUploadDropzone
            existingFileName={resume?.name}
            onUpload={onResume}
            uploading={reading}
            uploadingLabel="Reading resume..."
            prompt={resume ? "Use a different resume" : "Upload the client's resume to fill in the form"}
          />
        </div>
      )}

      {admins && (
        <div className="space-y-2">
          <Label htmlFor="client-admin">Assign to admin</Label>
          <select
            id="client-admin"
            required
            value={assignedAdminId}
            onChange={(e) => setAssignedAdminId(e.target.value)}
            className="h-9 w-full rounded-lg border border-input bg-transparent px-3 text-sm"
          >
            <option value="" disabled>
              Choose an admin…
            </option>
            {admins.map((a) => (
              <option key={a.userId} value={a.userId} disabled={a.activeClients >= clientLimit}>
                {a.name} ({a.activeClients}/{clientLimit}){a.activeClients >= clientLimit ? " · full" : ""}
              </option>
            ))}
          </select>
          {admins.length === 0 && (
            <p className="text-xs text-muted-foreground">Invite an admin first. Clients must belong to an admin.</p>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="firstName" label="First name" hint={hint("firstName")} required value={fields.firstName} onChange={set("firstName")} />
        <Field id="lastName" label="Last name" hint={hint("lastName")} value={fields.lastName} onChange={set("lastName")} />
        <Field id="email" label="Email" type="email" hint={hint("email")} value={fields.email} onChange={set("email")} />
        <Field id="phone" label="Phone" type="tel" hint={hint("phone")} value={fields.phone} onChange={set("phone")} />
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <Label>Country of origin</Label>
            {hint("countryOfOrigin")}
          </div>
          <CountrySelect value={fields.countryOfOrigin} onChange={set("countryOfOrigin")} />
        </div>
        <Field
          id="currentLocation"
          label="Current location"
          placeholder="e.g. Toronto, ON"
          hint={hint("currentLocation")}
          value={fields.currentLocation}
          onChange={set("currentLocation")}
        />
        <div className="sm:col-span-2">
          <Field
            id="targetRole"
            label="Target role"
            placeholder="e.g. Registered Nurse, Data Analyst"
            hint={hint("targetRole")}
            value={fields.targetRole}
            onChange={set("targetRole")}
          />
        </div>
      </div>

      <div className="space-y-2">
        <Label htmlFor="notes">Notes</Label>
        <Textarea
          id="notes"
          rows={4}
          maxLength={2000}
          value={fields.notes}
          onChange={(e) => set("notes")(e.target.value)}
          placeholder="Anything that helps you support this client. Only you and your organization owner can see this."
        />
      </div>

      <div className="flex gap-3">
        <Button type="submit" disabled={saving || reading}>
          {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          {editing ? "Save changes" : "Add client"}
        </Button>
        <ButtonLink href={editing ? `/org/${slug}/clients/${client.id}` : `/org/${slug}/clients`} variant="outline">
          Cancel
        </ButtonLink>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  hint,
  value,
  onChange,
  type = "text",
  required,
  placeholder,
}: {
  id: string;
  label: string;
  hint?: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  type?: string;
  required?: boolean;
  placeholder?: string;
}) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>{label}</Label>
        {hint}
      </div>
      <Input id={id} type={type} required={required} placeholder={placeholder} value={value} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}
