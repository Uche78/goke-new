"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";

// Supabase token hashes are hex; allow a little room in case the format changes
const TOKEN_HASH = /^[A-Za-z0-9_-]{16,256}$/;

/**
 * Second half of the password-reset link. The email links to /auth/confirm,
 * which only shows a button; the one-time token is used here, when the person
 * clicks it. That way email security scanners that open links automatically
 * can't use the token up first.
 *
 * Verifying the token hash (not a PKCE code) means the link works on any
 * device or browser, not just the one where the reset was requested.
 */
export async function confirmPasswordReset(formData: FormData) {
  const tokenHash = formData.get("token_hash");
  if (typeof tokenHash !== "string" || !TOKEN_HASH.test(tokenHash)) {
    redirect("/auth/confirm?error=invalid");
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: "recovery", token_hash: tokenHash });
  if (error) {
    console.error("Password reset link verification failed:", error.message);
    redirect("/auth/confirm?error=expired");
  }

  redirect("/update-password");
}
