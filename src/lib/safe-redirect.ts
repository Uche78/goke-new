// A base that can never be a real site; anything that parses to another origin is off-site.
const SAFE_BASE = "https://goke.invalid";

// Control characters (tab, newline, …) and backslashes. URL parsers silently
// delete tab/newline and treat "\" as "/", which is how "/\t/evil.com" and
// "/\evil.com" turn into "//evil.com". Reject them outright.
const UNSAFE_CHARS = /[\u0000-\u001F\u007F\\]/;

/**
 * Returns a same-site path ("/x?y#z") that is safe to redirect to, or null.
 *
 * Checks where the value actually leads after URL parsing (the way browsers,
 * Next.js and Node resolve it), not just how the text starts (GQ-008). The
 * returned value is the parser's normalised path, so callers never pass the
 * raw input on.
 */
export function safeRedirectPath(value: string | null | undefined): string | null {
  if (!value || !value.startsWith("/") || UNSAFE_CHARS.test(value)) return null;

  let url: URL;
  try {
    url = new URL(value, SAFE_BASE);
  } catch {
    return null;
  }
  if (url.origin !== SAFE_BASE) return null;

  const path = url.pathname + url.search + url.hash;
  // Belt and braces: the normalised result must itself be a plain local path.
  return path.startsWith("/") && !path.startsWith("//") ? path : null;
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
