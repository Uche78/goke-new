import { createServerClient } from "@supabase/ssr";
import { NextRequest, NextResponse } from "next/server";
import { safeRedirectPath } from "@/lib/safe-redirect";

const AUTH_ROUTES = ["/login", "/signup", "/forgot-password"];
const PROTECTED_ROUTES = [
  "/dashboard",
  "/profile",
  "/career-analysis",
  "/career-plan",
  "/resume-optimizer",
  "/interview-prep",
  "/org",
  "/platform",
];

// Org workspace and platform console don't need the personal onboarding flow
const ORG_ROUTES = ["/org", "/platform"];


export async function middleware(request: NextRequest) {
  let supabaseResponse = NextResponse.next({ request });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value)
          );
          supabaseResponse = NextResponse.next({ request });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          );
        },
      },
    }
  );

  // Always use getUser() — never getSession() (validates JWT with Supabase server)
  const {
    data: { user },
  } = await supabase.auth.getUser();

  const path = request.nextUrl.pathname;

  // Redirect authenticated users away from auth pages
  if (AUTH_ROUTES.some((r) => path.startsWith(r)) && user) {
    const next = safeRedirectPath(request.nextUrl.searchParams.get("redirectTo")) ?? "/dashboard";
    return NextResponse.redirect(new URL(next, request.url));
  }

  // Redirect unauthenticated users away from protected pages
  if (PROTECTED_ROUTES.some((r) => path.startsWith(r)) && !user) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("redirectTo", path);
    return NextResponse.redirect(loginUrl);
  }

  // Onboarding guard — redirect to /onboarding if not completed.
  // Org members who never did personal onboarding go to their org workspace instead.
  if (
    user &&
    PROTECTED_ROUTES.some((r) => path.startsWith(r)) &&
    !ORG_ROUTES.some((r) => path.startsWith(r)) &&
    path !== "/onboarding"
  ) {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed")
      .eq("id", user.id)
      .single();

    if (profile && !profile.onboarding_completed) {
      const { count } = await supabase
        .from("organization_members")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id);
      if (count) return NextResponse.redirect(new URL("/org", request.url));
      // Remember where they were going, so onboarding can return them there
      const onboardingUrl = new URL("/onboarding", request.url);
      if (path !== "/dashboard") onboardingUrl.searchParams.set("next", path);
      return NextResponse.redirect(onboardingUrl);
    }
  }

  // Prevent re-doing onboarding if already completed
  if (user && path === "/onboarding") {
    const { data: profile } = await supabase
      .from("profiles")
      .select("onboarding_completed")
      .eq("id", user.id)
      .single();

    if (profile?.onboarding_completed) {
      return NextResponse.redirect(new URL("/dashboard", request.url));
    }
  }

  return supabaseResponse;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
