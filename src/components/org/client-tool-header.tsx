import Link from "next/link";
import { ArrowLeft, Info } from "lucide-react";
import { ButtonLink } from "@/components/ui/button-link";
import type { Client } from "@/types/database";

/** Back link to the client plus a page title, used on every client tool page. */
export function ClientToolHeader({
  slug,
  client,
  clientName,
  title,
  subtitle,
  action,
}: {
  slug: string;
  client: Pick<Client, "id">;
  clientName: string;
  title: string;
  subtitle?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className="space-y-3">
      <Link
        href={`/org/${slug}/clients/${client.id}`}
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft size={14} />
        {clientName}
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-bold">{title}</h1>
          {subtitle && <div className="text-sm text-muted-foreground">{subtitle}</div>}
        </div>
        {action}
      </div>
    </div>
  );
}

/** Why a tool can't be run right now, with a way forward. */
export function ToolUnavailable({
  slug,
  clientId,
  reason,
}: {
  slug: string;
  clientId: string;
  reason: "archived" | "suspended" | "no_resume";
}) {
  const messages = {
    archived: "This client is archived. Reactivate them from their page to run tools.",
    suspended: "This organization is suspended. Contact Goke to restore access.",
    no_resume: "Upload a resume for this client first. The tools work from their resume.",
  };
  return (
    <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-5">
      <Info size={18} className="mt-0.5 shrink-0 text-accent" />
      <div className="space-y-3 text-sm">
        <p>{messages[reason]}</p>
        {reason !== "suspended" && (
          <ButtonLink href={`/org/${slug}/clients/${clientId}`} variant="outline" size="sm">
            Go to client
          </ButtonLink>
        )}
      </div>
    </div>
  );
}
