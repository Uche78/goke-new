"use server";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { safeRedirectPath } from "@/lib/safe-redirect";
import { confirmKind } from "@/lib/auth/confirm-kind";

// Supabase token hashes are hex; allow a little room in case the format changes
const TOKEN_HASH = /^[A-Za-z0-9_-]{16,256}$/;

/**
 * Second half of an emailed link (password reset or sign-up confirmation).
 * The email links to /auth/confirm, which only shows a button; the one-time
 * token is used here, when the person clicks it. That way email security
 * scanners that open links automatically can't use the token up first.
 *
 * Verifying the token hash (not a PKCE code) means the link works on any
 * device or browser, not just the one where it was requested.
 */
export async function confirmEmailLink(formData: FormData) {
  const tokenHash = formData.get("token_hash");
  const kind = confirmKind(String(formData.get("type") ?? ""));
  const next = safeRedirectPath(String(formData.get("next") ?? ""));

  if (!kind) redirect("/auth/confirm?error=invalid");
  const failed = `/auth/confirm?error=expired&type=${kind}`;
  if (typeof tokenHash !== "string" || !TOKEN_HASH.test(tokenHash)) redirect(failed);

  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: kind, token_hash: tokenHash });
  if (error) {
    console.error(`Email link (${kind}) verification failed:`, error.message);
    redirect(failed);
  }

  redirect(kind === "recovery" ? "/update-password" : (next ?? "/dashboard"));
}
