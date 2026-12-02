"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { acceptInvite } from "@/app/actions/invites";
import { createClient } from "@/lib/supabase/client";

export function AcceptInviteButton({ token }: { token: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onAccept = () =>
    startTransition(async () => {
      const result = await acceptInvite(token);
      if (!result.ok) {
        toast.error(result.error);
        return;
      }
      toast.success("Welcome aboard!");
      router.push(`/org/${result.data.slug}`);
      router.refresh();
    });

  return (
    <Button className="w-full" onClick={onAccept} disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      Accept invitation
    </Button>
  );
}

export function SwitchAccountButton({ loginHref }: { loginHref: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const onSwitch = () =>
    startTransition(async () => {
      await createClient().auth.signOut();
      router.push(loginHref);
      router.refresh();
    });

  return (
    <Button variant="outline" className="w-full" onClick={onSwitch} disabled={pending}>
      {pending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
      Sign out and switch account
    </Button>
  );
}
