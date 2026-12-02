"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Coins, Loader2, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ButtonLink } from "@/components/ui/button-link";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { CountrySelect, COUNTRIES } from "@/components/shared/country-select";
import { STAGES, SUB_STAGES } from "@/components/career-analysis/step-career-stage";
import { cn } from "@/lib/utils";

// ─── Shared run logic ─────────────────────────────────────────────────────────

type RunPayload = Record<string, unknown>;

function useClientToolRun(endpoint: string) {
  const [running, setRunning] = useState(false);

  const run = async (body: RunPayload): Promise<{ ok: true; data: RunPayload } | { ok: false; data?: RunPayload }> => {
    setRunning(true);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = (await res.json().catch(() => ({}))) as RunPayload;
      if (res.ok) return { ok: true, data };

      if (res.status === 402) {
        toast.error(
          `Your organization doesn't have enough credits left this month (this needs ${data.required}, ${data.balance} left). Contact Goke to top up.`,
          { duration: 10000 }
        );
      } else if (data.error !== "duplicate") {
        toast.error(typeof data.error === "string" ? data.error : "Something went wrong. Please try again.");
      }
      return { ok: false, data };
    } catch {
      toast.error("Couldn't reach Goke. Check your connection and try again.");
      return { ok: false };
    } finally {
      setRunning(false);
    }
  };

  return { running, run };
}

function CostNote({ cost, balance }: { cost: number; balance: number }) {
  return (
    <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
      <Coins size={14} className="text-accent" />
      Uses {cost} credit{cost === 1 ? "" : "s"} from your organization&apos;s pool ({balance.toLocaleString()} left). Failed
      runs are refunded.
    </p>
  );
}

function RunningNote({ what }: { what: string }) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
      <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin text-accent" />
      <div className="text-sm">
        <p className="font-medium">{what}</p>
        <p className="text-muted-foreground">This usually takes under a minute. Please keep this page open.</p>
      </div>
    </div>
  );
}

/** Picks a country from free-text like "Toronto, Canada", if one is named. */
function guessCountry(location: string | null) {
  if (!location) return "";
  const lower = location.toLowerCase();
  return COUNTRIES.find((c) => new RegExp(`\\b${c.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`).test(lower)) ?? "";
}

// ─── Career analysis ──────────────────────────────────────────────────────────

interface AnalysisFormProps {
  clientId: string;
  slug: string;
  firstName: string;
  currentLocation: string | null;
  cost: number;
  balance: number;
}

export function ClientAnalysisForm({ clientId, slug, firstName, currentLocation, cost, balance }: AnalysisFormProps) {
  const router = useRouter();
  const { running, run } = useClientToolRun(`/api/org/clients/${clientId}/career-analysis`);
  const [stage, setStage] = useState<"early" | "mid" | "late" | null>(null);
  const [subStage, setSubStage] = useState<string | null>(null);
  const initialCountry = useMemo(() => guessCountry(currentLocation), [currentLocation]);
  const [country, setCountry] = useState(initialCountry);
  const [duplicateId, setDuplicateId] = useState<string | null>(null);

  const base = `/org/${slug}/clients/${clientId}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!stage || !subStage) return toast.error("Choose a career stage and what best describes it.");
    if (!country) return toast.error("Choose the country where they're looking for work.");
    setDuplicateId(null);

    const result = await run({ stage, subStage, country });
    if (result.ok && typeof result.data.analysisId === "string") {
      router.push(`${base}/analysis/${result.data.analysisId}`);
    } else if (result.data?.error === "duplicate" && typeof result.data.existingId === "string") {
      setDuplicateId(result.data.existingId);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-8">
      {duplicateId && (
        <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-amber-900">
          <TriangleAlert size={16} className="mt-0.5 shrink-0" />
          <div className="space-y-2 text-sm">
            <p className="font-semibold">{firstName} already has an analysis for this stage and country.</p>
            <ButtonLink
              href={`${base}/analysis/${duplicateId}`}
              variant="outline"
              size="sm"
              className="border-amber-400 text-amber-900 hover:bg-amber-100"
            >
              View it
            </ButtonLink>
          </div>
        </div>
      )}

      <fieldset className="space-y-3" disabled={running}>
        <legend className="text-sm font-medium">Career stage</legend>
        <div className="grid gap-3 sm:grid-cols-3">
          {STAGES.map((s) => (
            <button
              key={s.value}
              type="button"
              onClick={() => {
                setStage(s.value);
                setSubStage(null);
              }}
              aria-pressed={stage === s.value}
              className={cn(
                "rounded-xl border p-4 text-left transition-colors",
                stage === s.value ? "border-accent bg-accent/5" : "border-border hover:border-accent/50"
              )}
            >
              <p className="text-sm font-semibold">{s.label}</p>
              <p className="mt-1 text-xs text-muted-foreground">{s.description}</p>
            </button>
          ))}
        </div>
      </fieldset>

      {stage && (
        <fieldset className="space-y-3" disabled={running}>
          <legend className="text-sm font-medium">Which best describes {firstName}?</legend>
          <div className="space-y-2">
            {SUB_STAGES[stage].map((s) => (
              <button
                key={s.value}
                type="button"
                onClick={() => setSubStage(s.value)}
                aria-pressed={subStage === s.value}
                className={cn(
                  "w-full rounded-lg border px-4 py-3 text-left text-sm transition-colors",
                  subStage === s.value ? "border-accent bg-accent/5" : "border-border hover:border-accent/50"
                )}
              >
                {/* The personal wording is first person; reword for the admin */}
                {s.label.replace(/^I am /, "They are ").replace(/^I /, "They ").replace(/\bmy\b/g, "their")}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      <div className="space-y-2">
        <Label>Country they&apos;re looking for work in</Label>
        <CountrySelect value={country} onChange={setCountry} placeholder="Select a country..." />
        <p className="text-xs text-muted-foreground">Used for salary ranges and job market insights.</p>
      </div>

      {running ? (
        <RunningNote what={`Analysing ${firstName}'s resume...`} />
      ) : (
        <div className="space-y-3">
          <CostNote cost={cost} balance={balance} />
          <Button type="submit" disabled={balance < cost}>
            Run career analysis
          </Button>
        </div>
      )}
    </form>
  );
}

// ─── Interview prep / resume optimizer ────────────────────────────────────────

interface JobFormProps {
  clientId: string;
  slug: string;
  firstName: string;
  defaultJobTitle: string | null;
  cost: number;
  balance: number;
}

export function ClientInterviewPrepForm(props: JobFormProps) {
  return <JobToolForm {...props} tool="interview-prep" />;
}

export function ClientOptimizerForm(props: JobFormProps) {
  return <JobToolForm {...props} tool="resume-optimize" />;
}

function JobToolForm({
  clientId,
  slug,
  firstName,
  defaultJobTitle,
  cost,
  balance,
  tool,
}: JobFormProps & { tool: "interview-prep" | "resume-optimize" }) {
  const router = useRouter();
  const { running, run } = useClientToolRun(`/api/org/clients/${clientId}/${tool}`);
  const [jobTitle, setJobTitle] = useState(defaultJobTitle ?? "");
  const [company, setCompany] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const isPrep = tool === "interview-prep";
  const base = `/org/${slug}/clients/${clientId}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (jobTitle.trim().length < 2) return toast.error("Enter the job title.");
    if (isPrep && !company.trim()) return toast.error("Enter the company.");
    if (jobDescription.trim().length < 50) return toast.error("Paste the full job description (at least 50 characters).");

    const result = await run(isPrep ? { jobTitle, company, jobDescription } : { jobTitle, jobDescription });
    if (!result.ok) return;
    const id = isPrep ? result.data.prepId : result.data.optimizationId;
    if (typeof id === "string") router.push(isPrep ? `${base}/interview-prep/${id}` : `${base}/resume-optimizer/${id}`);
  };

  return (
    <form onSubmit={submit} className="space-y-6">
      <fieldset className="space-y-6" disabled={running}>
        <div className={cn("grid gap-4", isPrep && "sm:grid-cols-2")}>
          <div className="space-y-2">
            <Label htmlFor="jobTitle">Job title</Label>
            <Input id="jobTitle" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} maxLength={200} />
          </div>
          {isPrep && (
            <div className="space-y-2">
              <Label htmlFor="company">Company</Label>
              <Input id="company" value={company} onChange={(e) => setCompany(e.target.value)} maxLength={200} />
            </div>
          )}
        </div>
        <div className="space-y-2">
          <Label htmlFor="jobDescription">Job description</Label>
          <Textarea
            id="jobDescription"
            value={jobDescription}
            onChange={(e) => setJobDescription(e.target.value)}
            rows={12}
            maxLength={20000}
            placeholder="Paste the full job posting here"
          />
        </div>
      </fieldset>

      {running ? (
        <RunningNote
          what={isPrep ? `Writing interview questions for ${firstName}...` : `Optimizing ${firstName}'s resume...`}
        />
      ) : (
        <div className="space-y-3">
          <CostNote cost={cost} balance={balance} />
          <Button type="submit" disabled={balance < cost}>
            {isPrep ? "Generate interview prep" : "Optimize resume"}
          </Button>
        </div>
      )}
    </form>
  );
}
