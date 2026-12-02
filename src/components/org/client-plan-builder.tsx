"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Coins, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PlanContent } from "@/components/career-plan/career-plan-view";
import { setClientPlanTask } from "@/app/actions/clients";
import { cn } from "@/lib/utils";
import type { CareerPlanResult } from "@/types/ai";

type Timeframe = "1mo" | "3mo" | "6mo";

const TIMEFRAMES: { value: Timeframe; label: string }[] = [
  { value: "1mo", label: "1 month" },
  { value: "3mo", label: "3 months" },
  { value: "6mo", label: "6 months" },
];

export interface ClientPlanSummary {
  id: string;
  pathIndex: number;
  timeframe: Timeframe;
  plan: CareerPlanResult;
  completedTasks: string[];
}

interface Props {
  clientId: string;
  firstName: string;
  analysisId: string;
  paths: { name: string }[];
  plans: ClientPlanSummary[];
  defaultPathIndex: number;
  /** Org writable and client active: can generate plans */
  canRun: boolean;
  /** Org writable: can tick off tasks */
  canEdit: boolean;
  costs: Record<Timeframe, number>;
  balance: number;
}

export function ClientPlanBuilder(props: Props) {
  const { clientId, firstName, analysisId, paths, plans, canRun, canEdit, costs, balance } = props;
  const router = useRouter();
  const [pathIndex, setPathIndex] = useState(Math.min(props.defaultPathIndex, Math.max(paths.length - 1, 0)));
  const [timeframe, setTimeframe] = useState<Timeframe>("1mo");
  const [generating, setGenerating] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  // Optimistic task state, keyed by plan id
  const [taskOverrides, setTaskOverrides] = useState<Record<string, string[]>>({});

  const current = plans.find((p) => p.pathIndex === pathIndex && p.timeframe === timeframe);
  const completed = current ? (taskOverrides[current.id] ?? current.completedTasks) : [];
  const cost = costs[timeframe];
  const busy = generating || refreshing;

  const generate = async () => {
    setGenerating(true);
    try {
      const res = await fetch(`/api/org/clients/${clientId}/career-plan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ analysisId, pathIndex, timeframe }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok) {
        startRefresh(() => router.refresh());
        return;
      }
      if (res.status === 402) {
        toast.error(
          `Your organization doesn't have enough credits left this month (this needs ${data.required}, ${data.balance} left). Contact Goke to top up.`,
          { duration: 10000 }
        );
      } else {
        toast.error(typeof data.error === "string" ? data.error : "Something went wrong. Please try again.");
      }
    } catch {
      toast.error("Couldn't reach Goke. Check your connection and try again.");
    } finally {
      setGenerating(false);
    }
  };

  const toggleTask = async (taskKey: string) => {
    if (!current || !canEdit) return;
    const done = !completed.includes(taskKey);
    const next = done ? [...completed, taskKey] : completed.filter((k) => k !== taskKey);
    setTaskOverrides((o) => ({ ...o, [current.id]: next }));
    const result = await setClientPlanTask(current.id, taskKey, done);
    if (!result.ok) {
      setTaskOverrides((o) => ({ ...o, [current.id]: completed }));
      toast.error(result.error);
    }
  };

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="text-sm font-medium">Career path</p>
        <div className="flex flex-wrap gap-2">
          {paths.map((p, i) => (
            <button
              key={i}
              type="button"
              onClick={() => setPathIndex(i)}
              disabled={busy}
              aria-pressed={pathIndex === i}
              className={cn(
                "rounded-lg border px-3 py-2 text-sm transition-colors",
                pathIndex === i ? "border-accent bg-accent/5 font-medium" : "border-border hover:border-accent/50"
              )}
            >
              {p.name}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-sm font-medium">Timeframe</p>
        <div className="inline-flex rounded-lg border border-border p-1">
          {TIMEFRAMES.map((t) => {
            const exists = plans.some((p) => p.pathIndex === pathIndex && p.timeframe === t.value);
            return (
              <button
                key={t.value}
                type="button"
                onClick={() => setTimeframe(t.value)}
                disabled={busy}
                aria-pressed={timeframe === t.value}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm transition-colors",
                  timeframe === t.value ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground"
                )}
              >
                {t.label}
                {exists && <span className="ml-1.5 inline-block h-1.5 w-1.5 rounded-full bg-accent align-middle" />}
              </button>
            );
          })}
        </div>
      </div>

      {current ? (
        <PlanContent plan={current.plan} completedTasks={completed} onToggle={toggleTask} />
      ) : busy ? (
        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-4">
          <Loader2 size={16} className="mt-0.5 shrink-0 animate-spin text-accent" />
          <div className="text-sm">
            <p className="font-medium">Building {firstName}&apos;s plan...</p>
            <p className="text-muted-foreground">This usually takes under a minute. Please keep this page open.</p>
          </div>
        </div>
      ) : canRun ? (
        <div className="space-y-3 rounded-xl border border-dashed border-border p-6">
          <p className="text-sm">
            No {TIMEFRAMES.find((t) => t.value === timeframe)?.label} plan for{" "}
            <span className="font-medium">{paths[pathIndex]?.name}</span> yet.
          </p>
          <p className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Coins size={14} className="text-accent" />
            Uses {cost} credit{cost === 1 ? "" : "s"} from your organization&apos;s pool ({balance.toLocaleString()} left).
          </p>
          <Button onClick={generate} disabled={balance < cost}>
            Generate plan
          </Button>
        </div>
      ) : (
        <p className="rounded-xl border border-dashed border-border p-6 text-sm text-muted-foreground">
          No plan for this path and timeframe yet.
        </p>
      )}
    </div>
  );
}
