import "server-only";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { BlockList, isIP } from "node:net";
import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import type { Readable } from "node:stream";

// ─── Limits ───────────────────────────────────────────────────────────────────

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB of (decompressed) page
const TIMEOUT_MS = 10_000; // whole fetch, all redirect hops included
const MAX_REDIRECTS = 3;
const ALLOWED_PORTS = new Set(["", "80", "443"]);
const ALLOWED_TYPES = ["text/html", "application/xhtml+xml", "text/plain"];

/** An error whose message is safe to show the user. */
export class ScrapeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ScrapeError";
  }
}

const GENERIC = "We couldn't read that page. Paste the job description instead.";

// ─── SSRF guard: addresses we will never connect to ───────────────────────────
// Checked on the IP the socket actually connects to (inside the DNS lookup), so
// hostnames like localtest.me, decimal IPs and DNS-rebinding tricks are caught.

const blocked = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, incl. cloud metadata 169.254.169.254
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // TEST-NET-1
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // TEST-NET-2
  ["203.0.113.0", 24], // TEST-NET-3
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) {
  blocked.addSubnet(net, prefix, "ipv4");
}
for (const [net, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  // No ::ffff:0:0/96 rule: Node's BlockList already checks IPv4-mapped IPv6
  // addresses (e.g. ::ffff:7f00:1) against the IPv4 rules above, and a /96
  // rule here would match EVERY IPv4 address.
  ["64:ff9b::", 96], // NAT64
  ["64:ff9b:1::", 48], // local NAT64
  ["100::", 64], // discard
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(net, prefix, "ipv6");
}

function isBlockedAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return blocked.check(address, "ipv4");
  if (family === 6) return blocked.check(address, "ipv6");
  return true; // not an IP at all: refuse
}

/** DNS lookup used for the real connection; refuses if ANY resolved address is internal. */
function safeLookup(
  hostname: string,
  options: { family?: number; all?: boolean; hints?: number },
  callback: (err: NodeJS.ErrnoException | null, address?: string | LookupAddress[], family?: number) => void
) {
  dnsLookup(hostname, { family: options.family ?? 0, hints: options.hints, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = addresses as LookupAddress[];
    if (list.length === 0 || list.some((a) => isBlockedAddress(a.address))) {
      return callback(new ScrapeError(GENERIC) as NodeJS.ErrnoException);
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

// ─── URL validation (every hop) ───────────────────────────────────────────────

function validateUrl(raw: string | URL): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ScrapeError("Please enter a valid URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new ScrapeError("Only http and https links are supported.");
  }
  if (url.username || url.password) throw new ScrapeError(GENERIC);
  if (!ALLOWED_PORTS.has(url.port)) throw new ScrapeError(GENERIC);

  // Literal IPs skip DNS, so check them here. (WHATWG URL already normalises
  // forms like http://2130706433/ and http://0x7f.1/ to dotted IPv4.)
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && isBlockedAddress(host)) throw new ScrapeError(GENERIC);

  return url;
}

// ─── One HTTP hop ─────────────────────────────────────────────────────────────

interface Hop {
  status: number;
  location?: string;
  body?: string;
}

function requestOnce(url: URL, signal: AbortSignal): Promise<Hop> {
  const mod = url.protocol === "https:" ? https : http;

  return new Promise<Hop>((resolve, reject) => {
    // Covers a timeout mid-body too, where a piped decompressor might never end.
    signal.addEventListener("abort", () => reject(new ScrapeError(GENERIC)), { once: true });

    const req = mod.request(
      url,
      {
        method: "GET",
        agent: false, // fresh socket per hop: no reuse of an already-validated connection
        lookup: safeLookup as unknown as http.RequestOptions["lookup"],
        signal,
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; Goke-Bot/1.0; +https://goke.io)",
          Accept: "text/html,application/xhtml+xml,text/plain;q=0.9",
          "Accept-Encoding": "gzip, deflate, br",
        },
      },
      (res) => {
        const status = res.statusCode ?? 0;

        if (status >= 300 && status < 400 && res.headers.location) {
          res.resume();
          return resolve({ status, location: res.headers.location });
        }
        if (status < 200 || status >= 300) {
          res.resume();
          return reject(new ScrapeError(GENERIC));
        }

        const type = (res.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
        if (type && !ALLOWED_TYPES.includes(type)) {
          res.resume();
          return reject(new ScrapeError("That link isn't a web page. Paste the job description instead."));
        }

        const declared = Number(res.headers["content-length"] ?? 0);
        const encoding = (res.headers["content-encoding"] ?? "").toLowerCase();
        if (!encoding && declared > MAX_BYTES) {
          res.destroy();
          return reject(new ScrapeError("That page is too large. Paste the job description instead."));
        }

        // Decompress ourselves so the size cap applies to the real (decompressed) size.
        let stream: Readable = res;
        if (encoding === "gzip" || encoding === "x-gzip") stream = res.pipe(zlib.createGunzip());
        else if (encoding === "deflate") stream = res.pipe(zlib.createInflate());
        else if (encoding === "br") stream = res.pipe(zlib.createBrotliDecompress());
        else if (encoding && encoding !== "identity") {
          res.resume();
          return reject(new ScrapeError(GENERIC));
        }

        res.on("error", () => reject(new ScrapeError(GENERIC)));
        const chunks: Buffer[] = [];
        let size = 0;
        stream.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) {
            res.destroy();
            stream.destroy();
            reject(new ScrapeError("That page is too large. Paste the job description instead."));
            return;
          }
          chunks.push(chunk);
        });
        stream.on("end", () => resolve({ status, body: Buffer.concat(chunks).toString("utf8") }));
        stream.on("error", () => reject(new ScrapeError(GENERIC)));
      }
    );
    req.on("error", (err) => reject(err instanceof ScrapeError ? err : new ScrapeError(GENERIC)));
    req.end();
  });
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Fetches a job posting and returns its text. Only public http(s) hosts on
 * ports 80/443 are reachable; redirects are followed manually (max 3) and
 * re-validated; the body is capped at 2 MB. Throws ScrapeError with a
 * user-safe message on any failure.
 */
export async function scrapeJobUrl(rawUrl: string): Promise<string> {
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  let url = validateUrl(rawUrl);
  let html: string | undefined;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await requestOnce(url, signal);
    if (res.location === undefined) {
      html = res.body ?? "";
      break;
    }
    if (hop === MAX_REDIRECTS) throw new ScrapeError(GENERIC);
    url = validateUrl(new URL(res.location, url));
  }
  if (html === undefined) throw new ScrapeError(GENERIC);

  // Dynamically import cheerio (server-only)
  const { load } = await import("cheerio");
  const $ = load(html);

  // Remove script, style, nav, footer elements
  $("script, style, nav, footer, header, aside, iframe").remove();

  // Try common job description selectors first
  const selectors = [
    '[class*="job-description"]',
    '[class*="jobDescription"]',
    '[class*="description"]',
    '[id*="job-description"]',
    '[id*="jobDescription"]',
    "article",
    "main",
  ];

  for (const selector of selectors) {
    const el = $(selector).first();
    if (el.length && el.text().trim().length > 200) {
      return el.text().replace(/\s+/g, " ").trim();
    }
  }

  // Fallback: get all body text
  return $("body").text().replace(/\s+/g, " ").trim().slice(0, 8000);
}
