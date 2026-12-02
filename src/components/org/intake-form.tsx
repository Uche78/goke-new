"use client";

import { useState, useTransition } from "react";
import { CheckCircle2, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CountrySelect } from "@/components/shared/country-select";
import { ResumeUploadDropzone } from "@/components/shared/resume-upload-dropzone";
import { submitIntake } from "@/app/actions/intake";

interface Props {
  token: string;
  orgName: string;
  defaultName: string | null;
  defaultEmail: string | null;
}

export function IntakeForm({ token, orgName, defaultName, defaultEmail }: Props) {
  const [first, ...rest] = (defaultName ?? "").trim().split(/\s+/);
  const [countryOfOrigin, setCountryOfOrigin] = useState("");
  const [resume, setResume] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [pending, startTransition] = useTransition();

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setError(null);
    const fd = new FormData(e.currentTarget);
    fd.set("countryOfOrigin", countryOfOrigin);
    if (resume) fd.set("resume", resume);
    startTransition(async () => {
      try {
        const result = await submitIntake(token, fd);
        if (result.ok) {
          setDone(true);
          window.scrollTo({ top: 0, behavior: "smooth" });
        } else {
          setError(result.error);
        }
      } catch {
        setError("Something went wrong. Check your connection and try again.");
      }
    });
  };

  if (done) {
    return (
      <div className="space-y-3 py-6 text-center">
        <CheckCircle2 size={32} strokeWidth={1.5} className="mx-auto text-accent" />
        <p className="text-lg font-semibold">Thank you!</p>
        <p className="text-muted-foreground">
          Your details have been sent to {orgName}. They&apos;ll be in touch with you soon. You can close this page.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-6">
      {/* Spam trap: hidden from people, filled in by bots */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input type="text" name="website" tabIndex={-1} autoComplete="off" />
        </label>
      </div>

      <fieldset className="space-y-4" disabled={pending}>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name" name="firstName" required defaultValue={first || ""} autoComplete="given-name" max={80} />
          <Field label="Last name" name="lastName" defaultValue={rest.join(" ")} autoComplete="family-name" max={80} />
          <Field label="Email" name="email" type="email" defaultValue={defaultEmail ?? ""} autoComplete="email" max={200} />
          <Field label="Phone" name="phone" type="tel" autoComplete="tel" max={40} />
          <div className="space-y-2">
            <Label>Country of origin</Label>
            <CountrySelect value={countryOfOrigin} onChange={setCountryOfOrigin} placeholder="Select a country..." />
          </div>
          <Field label="Where you live now" name="currentLocation" placeholder="City, country" autoComplete="address-level2" max={120} />
        </div>
        <Field label="What kind of job are you looking for?" name="targetRole" placeholder="e.g. Accountant, nurse, software developer" max={120} />

        <div className="space-y-2">
          <Label>Resume (optional)</Label>
          <ResumeUploadDropzone
            existingFileName={resume?.name ?? null}
            onUpload={async (file) => setResume(file)}
            prompt="Drop your resume here or click to choose (PDF or DOCX, up to 5 MB)"
          />
        </div>

        <label className="flex items-start gap-3 text-sm">
          <input type="checkbox" name="consent" required className="mt-0.5 h-4 w-4 accent-[var(--accent)]" />
          <span>
            I agree to share these details and my resume with {orgName} so they can help me with my job search. They use
            Goke to do this.
          </span>
        </label>
      </fieldset>

      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </p>
      )}

      <Button type="submit" className="w-full" disabled={pending}>
        {pending && <Loader2 size={16} className="mr-2 animate-spin" />}
        {pending ? "Sending…" : "Send my details"}
      </Button>
    </form>
  );
}

function Field({
  label,
  name,
  max,
  ...props
}: { label: string; name: string; max: number } & Omit<React.ComponentProps<typeof Input>, "name" | "maxLength">) {
  return (
    <div className="space-y-2">
      <Label htmlFor={name}>
        {label}
        {props.required && <span className="text-destructive"> *</span>}
      </Label>
      <Input id={name} name={name} maxLength={max} {...props} />
    </div>
  );
}
