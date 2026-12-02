import "server-only";
import { createHash } from "crypto";
import { headers } from "next/headers";
import { createAdminClient } from "@/lib/supabase/admin";

/** The caller's IP, hashed so raw addresses are never stored. */
export async function hashedClientIp() {
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
  return createHash("sha256").update(`goke-rl:${ip}`).digest("hex").slice(0, 32);
}

/**
 * Records a hit for `key` and returns whether it's within `max` per `windowSeconds`.
 * Fails open (allows) if the database call errors, and logs it.
 */
export async function rateLimit(key: string, windowSeconds: number, max: number): Promise<boolean> {
  const { data, error } = await createAdminClient().rpc("rate_limit_hit", {
    p_key: key,
    p_window_seconds: windowSeconds,
    p_max: max,
  });
  if (error) {
    console.error("rate_limit_hit failed:", error);
    return true;
  }
  return data === true;
}
