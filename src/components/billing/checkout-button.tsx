"use client";

import { useState, type ComponentProps } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";

type Props = Omit<ComponentProps<typeof Button>, "onClick"> & {
  product: "credit_pack" | "pro";
};

/** Starts Stripe Checkout for the credit pack or the Pro subscription. */
export function CheckoutButton({ product, children, disabled, ...buttonProps }: Props) {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const start = async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/stripe/create-checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ product }),
      });
      if (res.status === 401) {
        router.push("/signup?redirectTo=%2Fpricing");
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.url) {
        window.location.href = data.url;
        return;
      }
      toast.error(data.message ?? data.error ?? "Couldn't start checkout. Please try again.");
    } catch {
      toast.error("Couldn't start checkout. Please try again.");
    }
    setLoading(false);
  };

  return (
    <Button onClick={start} disabled={disabled || loading} {...buttonProps}>
      {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      {loading ? "Redirecting…" : children}
    </Button>
  );
}
