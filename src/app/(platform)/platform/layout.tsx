import type { Metadata } from "next";
import Link from "next/link";
import { requirePlatformAdmin } from "@/lib/org/access";
import { PlatformSignOut } from "@/components/platform/platform-sign-out";

export const metadata: Metadata = {
  title: { template: "%s · Goke Platform", default: "Goke Platform" },
  robots: { index: false, follow: false },
};

export default async function PlatformLayout({ children }: { children: React.ReactNode }) {
  await requirePlatformAdmin();

  return (
    <div className="min-h-screen flex flex-col">
      <header className="border-b border-border bg-sidebar">
        <div className="max-w-6xl mx-auto flex h-14 items-center justify-between px-6">
          <div className="flex items-center gap-6">
            <Link href="/platform" className="font-bold text-primary">
              Goke <span className="font-medium text-muted-foreground">Platform</span>
            </Link>
            <Link href="/platform" className="text-sm font-medium hover:text-primary">
              Organizations
            </Link>
            <Link href="/platform/usage" className="text-sm font-medium hover:text-primary">
              Usage
            </Link>
          </div>
          <div className="flex items-center gap-4">
            <Link href="/dashboard" className="text-sm text-muted-foreground hover:text-foreground">
              My dashboard
            </Link>
            <PlatformSignOut />
          </div>
        </div>
      </header>
      <main className="flex-1 p-6">
        <div className="max-w-6xl mx-auto">{children}</div>
      </main>
    </div>
  );
}
