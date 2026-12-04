/** Only allow same-site relative paths (blocks //evil.com, /\evil.com and absolute URLs). */
export function safeRedirectPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || value.startsWith("//") || value.startsWith("/\\")) return null;
  return value;
}

/**
 * Where to send a user after onboarding. Strict allowlist of in-app tool pages
 * (letters, digits, "-", "_" and "/" only), so it can never become an
 * off-site redirect however it is encoded.
 */
const POST_ONBOARDING_PATH =
  /^\/(dashboard|profile|career-analysis|career-plan|resume-optimizer|interview-prep)(\/[A-Za-z0-9_-]+)*$/;

export function safePostOnboardingPath(value: string | null | undefined): string | null {
  return value && POST_ONBOARDING_PATH.test(value) ? value : null;
}
