import { hashedClientIp, rateLimit } from "@/lib/rate-limit";

/**
 * Receives Content-Security-Policy violation reports (GQ-016) and logs a short
 * summary to the server logs (Vercel → Logs, search "CSP violation").
 *
 * Browsers send either the legacy `report-uri` format
 *   { "csp-report": { "violated-directive": ..., "blocked-uri": ... } }
 * or the Reporting API format
 *   [{ "type": "csp-violation", "body": { "effectiveDirective": ..., "blockedURL": ... } }]
 *
 * Public by necessity (browsers post without credentials), so it is size-capped
 * and rate limited, never echoes input, and always answers 204.
 */

const MAX_BODY_CHARS = 16_000;
const MAX_REPORTS_PER_REQUEST = 10;

type Raw = Record<string, unknown>;

const str = (v: unknown, max = 300) => (typeof v === "string" ? v.slice(0, max) : undefined);

/** Drop query strings and fragments: they can carry tokens or personal data. */
const stripQuery = (v: unknown) => {
  const s = str(v);
  if (!s) return undefined;
  try {
    const u = new URL(s);
    return `${u.origin}${u.pathname}`;
  } catch {
    return s.split(/[?#]/)[0];
  }
};

function summarize(r: Raw) {
  return {
    directive: str(r.effectiveDirective ?? r["effective-directive"] ?? r.violatedDirective ?? r["violated-directive"], 100),
    blocked: stripQuery(r.blockedURL ?? r["blocked-uri"]),
    page: stripQuery(r.documentURL ?? r["document-uri"]),
    source: stripQuery(r.sourceFile ?? r["source-file"]),
    line: typeof (r.lineNumber ?? r["line-number"]) === "number" ? (r.lineNumber ?? r["line-number"]) : undefined,
    sample: str(r.sample ?? r["script-sample"], 80),
    disposition: str(r.disposition, 20),
  };
}

const noContent = () => new Response(null, { status: 204 });

export async function POST(request: Request) {
  const ip = await hashedClientIp();
  if (!(await rateLimit(`csp-report:ip:${ip}`, 10 * 60, 20))) return noContent();

  const text = await request.text().catch(() => "");
  if (!text || text.length > MAX_BODY_CHARS) return noContent();

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return noContent();
  }

  const reports: Raw[] = [];
  if (Array.isArray(parsed)) {
    for (const item of parsed.slice(0, MAX_REPORTS_PER_REQUEST)) {
      const body = (item as Raw | null)?.body;
      if ((item as Raw | null)?.type === "csp-violation" && body && typeof body === "object") reports.push(body as Raw);
    }
  } else if (parsed && typeof parsed === "object" && (parsed as Raw)["csp-report"]) {
    const body = (parsed as Raw)["csp-report"];
    if (body && typeof body === "object") reports.push(body as Raw);
  }

  for (const r of reports) console.warn("CSP violation", JSON.stringify(summarize(r)));
  return noContent();
}
