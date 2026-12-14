import Image from "next/image";
import Link from "next/link";
import { AuthNav } from "@/components/auth/auth-nav";

/**
 * Login and sign-up: form on the left, photo on the right (she faces the
 * form). The photo is hidden on small screens so the form comes first.
 */
export default function SplitAuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-screen bg-[#efece5] lg:p-4">
      <div className="flex min-h-screen flex-col bg-background lg:min-h-[calc(100vh-2rem)] lg:rounded-3xl lg:shadow-sm">
        {/* Full-width header: logo left, menu centred */}
        <header className="relative flex items-center justify-between px-6 pt-6 sm:px-12 lg:px-16 xl:px-20">
          <Link href="/" className="text-2xl font-bold text-primary">
            Goke
          </Link>
          <AuthNav />
        </header>

        <div className="flex flex-1">
        {/* Form side */}
        <div className="flex w-full flex-col px-6 pb-6 sm:px-12 lg:w-[46%] lg:px-16 xl:px-20">
          <main className="flex flex-1 items-center justify-center py-10">
            <div className="w-full max-w-sm">{children}</div>
          </main>

          <footer className="text-xs text-muted-foreground">
            &copy; {new Date().getFullYear()} Goke ·{" "}
            <Link href="/privacy" className="hover:text-foreground">
              Privacy
            </Link>{" "}
            ·{" "}
            <Link href="/terms" className="hover:text-foreground">
              Terms
            </Link>
          </footer>
        </div>

        {/* Photo side */}
        {/* Kept close to the photo's real size so it stays sharp */}
        <div className="hidden flex-1 items-center justify-center p-8 lg:flex">
          <div className="relative aspect-square w-full max-w-[min(600px,calc(100vh-6rem))] overflow-hidden rounded-3xl shadow-sm">
            <Image
              src="/careerpro.jpg"
              alt="A smiling professional in a bright office"
              fill
              priority
              quality={90}
              sizes="(min-width: 1024px) 600px, 0px"
              className="object-cover object-[72%_30%]"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#0f1f18]/85 via-[#0f1f18]/25 to-transparent" />

            <div className="absolute inset-x-0 bottom-0 p-8 text-white xl:p-10">
              <p className="mb-4 inline-flex items-center rounded-full bg-white/15 px-3 py-1 text-xs font-medium backdrop-blur-sm">
                Goke for job seekers in Canada
              </p>
              <h2 className="max-w-md text-2xl font-bold leading-tight xl:text-3xl">
                Your next role starts with a clear plan.
              </h2>
              <p className="mt-3 max-w-md text-sm text-white/80 xl:text-base">
                Career analysis, resume optimization and interview prep, built around your experience.
              </p>
            </div>
          </div>
        </div>
        </div>
      </div>
    </div>
  );
}
