import { escapeHtml } from "./escape-html";

export const CONTACT_REASONS = {
  support: "Individual Support",
  demo: "Demo Request",
  partnership: "Partnership Inquiry",
  other: "Other",
} as const;

export type ContactReason = keyof typeof CONTACT_REASONS;

export interface ContactMessage {
  name: string;
  email: string;
  reason: ContactReason;
  message: string;
}

/**
 * Subject and HTML for the contact-form notification (GQ-015).
 * Every visitor-supplied value is escaped before it goes into the HTML, and
 * line breaks are removed from anything that goes into the subject.
 */
export function buildContactEmail(m: ContactMessage): { subject: string; html: string } {
  const label = CONTACT_REASONS[m.reason];
  const oneLine = (s: string) => s.replace(/[\r\n\t]+/g, " ").trim();

  const name = escapeHtml(m.name);
  const email = escapeHtml(m.email);
  const message = escapeHtml(m.message);

  return {
    subject: `[${label}] Message from ${oneLine(m.name)}`,
    html: `
      <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto;">
        <h2 style="color: #2a5144;">New message from the Goke contact form</h2>
        <table style="width: 100%; border-collapse: collapse; margin-bottom: 24px;">
          <tr>
            <td style="padding: 8px 0; color: #666; width: 120px;"><strong>Name</strong></td>
            <td style="padding: 8px 0; color: #1a1a1a;">${name}</td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #666;"><strong>Email</strong></td>
            <td style="padding: 8px 0; color: #1a1a1a;"><a href="mailto:${email}">${email}</a></td>
          </tr>
          <tr>
            <td style="padding: 8px 0; color: #666;"><strong>Reason</strong></td>
            <td style="padding: 8px 0; color: #1a1a1a;">${label}</td>
          </tr>
        </table>
        <div style="background: #f5f5f5; padding: 16px; border-radius: 8px;">
          <strong style="color: #666; display: block; margin-bottom: 8px;">Message</strong>
          <p style="color: #1a1a1a; margin: 0; white-space: pre-wrap;">${message}</p>
        </div>
        <p style="color: #999; font-size: 12px; margin-top: 24px;">
          Reply directly to this email to respond to ${name}.
        </p>
      </div>
    `,
  };
}
