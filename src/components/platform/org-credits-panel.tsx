"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { adjustOrgCredits } from "@/app/actions/platform";
import type { OrgCreditLedgerEntry } from "@/types/database";

const TYPE_LABELS: Record<OrgCreditLedgerEntry["type"], string> = {
  usage: "Usage",
  monthly_reset: "Monthly reset",
  top_up: "Top-up",
  adjustment: "Adjustment",
};

interface Props {
  orgId: string;
  balance: number;
  allowance: number;
  resetAt: string | null;
  ledger: OrgCreditLedgerEntry[];
}

export function OrgCreditsPanel({ orgId, balance, allowance, resetAt, ledger }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    startTransition(async () => {
      const result = await adjustOrgCredits(orgId, { amount: Number(amount), note });
      if (!result.ok) return void toast.error(result.error);
      toast.success(`Balance is now ${result.data.balance.toLocaleString()}`);
      setAmount("");
      setNote("");
      router.refresh();
    });
  };

  return (
    <div className="space-y-5">
      <div>
        <p className="text-2xl font-semibold">
          {balance.toLocaleString()}
          <span className="text-base font-normal text-muted-foreground"> / {allowance.toLocaleString()} this month</span>
        </p>
        {resetAt && (
          <p className="text-xs text-muted-foreground mt-0.5">Resets on {format(new Date(resetAt), "MMMM d, yyyy")}</p>
        )}
      </div>

      <form onSubmit={onSubmit} className="flex flex-wrap items-end gap-3">
        <div className="space-y-2">
          <Label htmlFor="credit-amount">Add or remove credits</Label>
          <Input
            id="credit-amount"
            type="number"
            step={1}
            placeholder="e.g. 5000 or -500"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            className="w-40"
            required
          />
        </div>
        <div className="space-y-2 flex-1 min-w-48">
          <Label htmlFor="credit-note">Note (optional)</Label>
          <Input id="credit-note" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Invoice #1042" />
        </div>
        <Button type="submit" variant="outline" disabled={pending || !amount}>
          {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Apply
        </Button>
      </form>

      {ledger.length > 0 && (
        <div>
          <p className="text-sm font-medium mb-2">Recent activity</p>
          <ul className="divide-y divide-border rounded-lg border border-border text-sm">
            {ledger.map((entry) => (
              <li key={entry.id} className="flex items-center justify-between gap-4 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate">
                    {TYPE_LABELS[entry.type]}
                    {entry.note && <span className="text-muted-foreground"> · {entry.note}</span>}
                  </p>
                  <p className="text-xs text-muted-foreground">{format(new Date(entry.created_at), "MMM d, yyyy h:mm a")}</p>
                </div>
                <div className="text-right shrink-0">
                  <p className={entry.amount < 0 ? "text-destructive" : "text-accent"}>
                    {entry.amount > 0 ? "+" : ""}
                    {entry.amount.toLocaleString()}
                  </p>
                  <p className="text-xs text-muted-foreground">{entry.balance_after.toLocaleString()}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
