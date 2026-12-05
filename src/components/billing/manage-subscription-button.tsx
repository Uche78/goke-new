"use client";

import { useState, type ComponentProps } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = Omit<ComponentProps<typeof Button>, "onClick">;

/** Opens Stripe's Customer Portal: cancel, change card, download invoices. */
export function ManageSubscriptionButton({ children = "Manage subscription", disabled, ...buttonProps }: Props) {
  const [loading, setLoading] = useState(false);

  const open = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/stripe/portal", { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      toast.error(data.error ?? "Couldn't open billing. Please try again.");
    } catch {
      toast.error("Couldn't open billing. Please try again.");
    }
    setLoading(false);
  };

  return (
    <Button onClick={open} disabled={disabled || loading} {...buttonProps}>
      {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {children}
    </Button>
  );
}
