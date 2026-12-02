import "server-only";
import { createHash, randomBytes } from "crypto";
import { headers } from "next/headers";
import { Resend } from "resend";
import { readableForeground } from "@/lib/org/branding";
import { orgSender, safeReplyTo } from "@/lib/org/email";
import type { Organization, OrgRole } from "@/types/database";

export const INVITE_TTL_DAYS = 7;

export function generateInviteToken() {
  const token = randomBytes(32).toString("base64url");
  return { token, tokenHash: hashInviteToken(token) };
}

export function hashInviteToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export function inviteExpiry() {
  return new Date(Date.now() + INVITE_TTL_DAYS * 24 * 60 * 60 * 1000).toISOString();
}

/** Origin of the current request, so links work on any deployment (preview, vercel.app, goke.io). */
export async function getSiteOrigin() {
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host");
  if (host) {
    const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
    return `${proto}://${host}`;
  }
  return process.env.NEXT_PUBLIC_SITE_URL ?? "https://goke.io";
}

export const ROLE_LABELS: Record<OrgRole, string> = {
  owner: "Organization Owner",
  admin: "Admin",
};

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Sends the branded invite email. Returns false (and logs) instead of throwing,
 * because the invite link is also shown in the UI and can be shared by hand.
 */
export async function sendInviteEmail(params: {
  to: string;
  firstName: string | null;
  role: OrgRole;
  org: Pick<Organization, "name" | "logo_url" | "brand_color">;
  inviteUrl: string;
  inviterName: string | null;
  /** The inviter's email, so replies reach them */
  replyTo?: string | null;
}): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) {
    console.warn("RESEND_API_KEY not set; invite email not sent");
    return false;
  }

  const { to, firstName, role, org, inviteUrl, inviterName, replyTo } = params;
  const brand = org.brand_color && /^#[0-9a-fA-F]{6}$/.test(org.brand_color) ? org.brand_color : "#2a5144";
  const orgName = escapeHtml(org.name);
  const greeting = firstName ? `Hi ${escapeHtml(firstName)},` : "Hi,";
  const inviter = inviterName ? `${escapeHtml(inviterName)} has invited you` : "You've been invited";
  const logo = org.logo_url
    ? `<img src="${escapeHtml(org.logo_url)}" alt="${orgName}" style="max-height:48px;max-width:200px;margin-bottom:16px;" />`
    : `<div style="font-size:20px;font-weight:700;color:${brand};margin-bottom:16px;">${orgName}</div>`;

  try {
    const resend = new Resend(process.env.RESEND_API_KEY);
    const { error } = await resend.emails.send({
      from: orgSender(org.name),
      to,
      replyTo: safeReplyTo(replyTo),
      subject: `You're invited to join ${org.name} on Goke`,
      html: `
        <div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#1a1a1a;">
          ${logo}
          <p>${greeting}</p>
          <p>${inviter} to join <strong>${orgName}</strong> on Goke as <strong>${ROLE_LABELS[role]}</strong>.</p>
          <p>Goke helps you support the people you work with: career analysis, resume optimization and interview preparation in one place.</p>
          <p style="margin:28px 0;">
            <a href="${inviteUrl}" style="background:${brand};color:${readableForeground(brand)};padding:12px 20px;border-radius:8px;text-decoration:none;font-weight:600;">Accept invitation</a>
          </p>
          <p style="font-size:13px;color:#666;">This link expires in ${INVITE_TTL_DAYS} days. If the button doesn't work, copy this link into your browser:<br/><a href="${inviteUrl}" style="color:#666;word-break:break-all;">${inviteUrl}</a></p>
          <p style="font-size:12px;color:#999;margin-top:32px;">Powered by Goke</p>
        </div>
      `,
    });
    if (error) {
      console.error("Invite email error:", error);
      return false;
    }
    return true;
  } catch (e) {
    console.error("Invite email error:", e);
    return false;
  }
}
