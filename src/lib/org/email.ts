import "server-only";
import { Resend } from "resend";
import { readableForeground } from "@/lib/org/branding";
import type { Organization } from "@/types/database";

export const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * "Org Name via Goke <address>". The address comes from RESEND_FROM_EMAIL
 * (which must be on a domain verified in Resend, e.g. notifications@goke.io);
 * the display name always comes from the org, so recipients see who it's from.
 */
export function orgSender(orgName: string) {
  const configured = process.env.RESEND_FROM_EMAIL?.trim();
  const address = configured?.match(/<([^>]+)>/)?.[1] ?? configured ?? "onboarding@resend.dev";
  const name = `${orgName} via Goke`.replace(/["<>\r\n\\]/g, "").slice(0, 100);
  return `"${name}" <${address}>`;
}

/** A reply-to that's safe to pass on, or undefined. */
export function safeReplyTo(email: string | null | undefined) {
  return email && /^[^\s@<>",]+@[^\s@<>",]+\.[^\s@<>",]+$/.test(email) ? email : undefined;
}

/**
 * Sends an email carrying the org's logo, name and colour.
 * `paragraphs` are trusted HTML: escape any user text with escapeHtml first.
 * Returns false (and logs) instead of throwing.
 */
export async function sendOrgEmail(params: {
  to: string;
  org: Pick<Organization, "name" | "logo_url" | "brand_color">;
  subject: string;
  paragraphs: string[];
  button?: { label: string; url: string };
  footnote?: string;
  /** Where replies go, usually the admin who sent it */
  replyTo?: string | null;
}): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) {
    console.warn("RESEND_API_KEY not set; email not sent:", params.subject);
    return false;
  }

  const { to, org, subject, paragraphs, button, footnote, replyTo } = params;
  const brand = org.brand_color && /^#[0-9a-fA-F]{6}$/.test(org.brand_color) ? org.brand_color : "#2a5144";
  const orgName = escapeHtml(org.name);
  const logo = org.logo_url
    ? `<img src="${escapeHtml(org.logo_url)}" alt="${orgName}" style="max-height:48px;max-width:200px;margin-bottom:16px;" />`
    : `<div style="font-size:20px;font-weight:700;color:${brand};margin-bottom:16px;">${orgName}</div>`;
  const buttonHtml = button
    ? `<p style="margin:28px 0;"><a href="${escapeHtml(button.url)}" style="background:${brand};color:${readableForeground(brand)};padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">${escapeHtml(button.label)}</a></p>
       <p style="font-size:13px;color:#666;">If the button doesn't work, copy this link into your browser:<br/><a href="${escapeHtml(button.url)}" style="color:#666;word-break:break-all;">${escapeHtml(button.url)}</a></p>`
    : "";

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: orgSender(org.name),
      to,
      replyTo: safeReplyTo(replyTo),
      subject,
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a;">
          ${logo}
          ${paragraphs.map((p) => `<p>${p}</p>`).join("\n")}
          ${buttonHtml}
          ${footnote ? `<p style="font-size:13px;color:#666;">${footnote}</p>` : ""}
          <p style="font-size:12px;color:#999;margin-top:32px;">Powered by Goke</p>
        </div>
      `,
    });
    if (error) {
      console.error("Org email error:", subject, error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Org email error:", subject, e);
    return false;
  }
}
