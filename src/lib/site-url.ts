/**
 * The public origin to use in links that leave the app (Stripe return URLs).
 *
 * Prefers NEXT_PUBLIC_SITE_URL when it is a valid https URL (or localhost in
 * development). Otherwise uses the origin the request actually arrived on, so
 * a missing or broken variable can never send customers to localhost.
 */
export function siteOrigin(request?: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    try {
      const url = new URL(configured);
      if (url.protocol === "https:" || url.hostname === "localhost") return url.origin;
    } catch {
      // fall through to the request's own origin
    }
  }
  if (request) {
    try {
      return new URL(request.url).origin;
    } catch {
      // fall through
    }
  }
  return "https://goke.io";
}
