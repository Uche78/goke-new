"use client";

import { useRouter } from "next/navigation";
import { LogOut } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export function PlatformSignOut() {
  const router = useRouter();
  return (
    <button
      onClick={async () => {
        await createClient().auth.signOut();
        router.push("/login");
      }}
      className="flex items-center gap-1.5 text-sm text-muted-foreground hover:text-destructive"
    >
      <LogOut size={14} />
      Sign out
    </button>
  );
}
