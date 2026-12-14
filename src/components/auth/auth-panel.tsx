import Link from "next/link";
import { ArrowLeft, type LucideIcon } from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * Branded card for the password-reset pages: an icon badge in the brand
 * colour, a centred heading, and matching spacing to the reset email.
 */
export function AuthPanel({
  icon: Icon,
  title,
  description,
  children,
}: {
  icon: LucideIcon;
  title: string;
  description?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <Card className="w-full max-w-md shadow-sm">
      <CardHeader className="items-center space-y-3 pb-2 text-center">
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent/10">
          <Icon size={28} strokeWidth={1.5} className="text-accent" />
        </div>
        <CardTitle className="text-2xl font-bold">{title}</CardTitle>
        {description && <CardDescription className="text-[15px] leading-relaxed">{description}</CardDescription>}
      </CardHeader>
      {children && <CardContent className="space-y-5 pt-4">{children}</CardContent>}
    </Card>
  );
}

export function BackToSignIn() {
  return (
    <div className="flex justify-center">
      <Link
        href="/login"
        className="flex items-center gap-1 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft size={14} />
        Back to sign in
      </Link>
    </div>
  );
}
