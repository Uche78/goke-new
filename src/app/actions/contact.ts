"use server";

import { Resend } from "resend";
import { z } from "zod";
import { CONTACT_REASONS, buildContactEmail, type ContactReason } from "@/lib/contact-email";
import { hashedClientIp, rateLimit } from "@/lib/rate-limit";

export type ContactResult = { ok: true } | { ok: false; error: string };

const reasonKeys = Object.keys(CONTACT_REASONS) as [ContactReason, ...ContactReason[]];

// Server-side copy of the form's rules: server actions are public endpoints,
// so the browser's validation can be skipped entirely (GQ-015).
const schema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.email().max(254),
  reason: z.enum(reasonKeys),
  message: z.string().trim().min(10).max(5000),
  // Honeypot: hidden from people, often filled in by bots
  website: z.string().max(500).optional(),
});

// Per visitor (hashed IP), and a site-wide cap that protects the Resend quota
// shared with org invite and intake emails.
const LIMITS = {
  burst: { windowSeconds: 10 * 60, max: 3 },
  daily: { windowSeconds: 24 * 60 * 60, max: 10 },
  siteDaily: { windowSeconds: 24 * 60 * 60, max: 50 },
};

const UNAVAILABLE = "Sorry, we couldn't send your message right now. Please try again later.";

/** "Goke Contact Form <address>", using RESEND_FROM_EMAIL when it is set (a verified-domain address). */
function contactSender(): string {
  const configured = process.env.RESEND_FROM_EMAIL?.trim();
  const address = configured?.match(/<([^>]+)>/)?.[1] ?? configured ?? "onboarding@resend.dev";
  return `Goke Contact Form <${address}>`;
}

export async function sendContactEmail(input: unknown): Promise<ContactResult> {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: "Please check the form and try again." };
  }
  const { website, ...message } = parsed.data;

  // Bot filled the hidden field: pretend it worked, send nothing
  if (website?.trim()) return { ok: true };

  const to = process.env.CONTACT_TO_EMAIL?.trim();
  const apiKey = process.env.RESEND_API_KEY;
  if (!to || !apiKey) {
    console.error("contact form not configured: CONTACT_TO_EMAIL and RESEND_API_KEY are required");
    return { ok: false, error: UNAVAILABLE };
  }

  const ip = await hashedClientIp();
  const [burstOk, dailyOk] = await Promise.all([
    rateLimit(`contact:ip:${ip}:burst`, LIMITS.burst.windowSeconds, LIMITS.burst.max),
    rateLimit(`contact:ip:${ip}:daily`, LIMITS.daily.windowSeconds, LIMITS.daily.max),
  ]);
  if (!burstOk || !dailyOk) {
    return { ok: false, error: "You've sent several messages recently. Please try again later." };
  }
  if (!(await rateLimit("contact:site:daily", LIMITS.siteDaily.windowSeconds, LIMITS.siteDaily.max))) {
    console.error("contact form: site-wide daily limit reached");
    return { ok: false, error: UNAVAILABLE };
  }

  const { subject, html } = buildContactEmail(message);
  try {
    const { error } = await new Resend(apiKey).emails.send({
      from: contactSender(),
      to,
      replyTo: message.email,
      subject,
      html,
    });
    if (error) {
      console.error("contact form: Resend error:", error);
      return { ok: false, error: UNAVAILABLE };
    }
  } catch (e) {
    console.error("contact form: send failed:", e);
    return { ok: false, error: UNAVAILABLE };
  }

  return { ok: true };
}
