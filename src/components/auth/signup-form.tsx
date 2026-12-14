"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LinkedInButton } from "./linkedin-button";
import { AuthPanel } from "./auth-panel";
import { createClient } from "@/lib/supabase/client";
import { safeRedirectPath } from "@/lib/safe-redirect";

const schema = z
  .object({
    email: z.email("Please enter a valid email"),
    password: z.string().min(8, "Password must be at least 8 characters"),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: "Passwords do not match",
    path: ["confirmPassword"],
  });

type FormData = z.infer<typeof schema>;

export function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTo = safeRedirectPath(searchParams.get("redirectTo"));
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: { email: searchParams.get("email") ?? "" },
  });

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    const supabase = createClient();
    const { data: result, error } = await supabase.auth.signUp({
      email: data.email,
      password: data.password,
      options: {
        // The confirmation email builds its link from this ({{ .RedirectTo }}), adding the
        // token hash, so it always carries a query string. See /auth/confirm.
        emailRedirectTo: `${window.location.origin}/auth/confirm?next=${encodeURIComponent(redirectTo ?? "/dashboard")}`,
      },
    });

    if (error) {
      toast.error(error.message);
      setLoading(false);
      return;
    }

    // Email confirmation turned off: already signed in
    if (result.session) {
      router.push(redirectTo ?? "/dashboard");
      router.refresh();
      return;
    }

    setSentTo(data.email);
    setLoading(false);
  };

  if (sentTo) {
    return (
      <AuthPanel
        icon={MailCheck}
        title="Confirm your email"
        description={
          <>
            We&apos;ve sent a link to <span className="font-medium text-foreground">{sentTo}</span>. Click it to finish
            creating your Goke account.
          </>
        }
      >
        <ul className="space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          <li>You can open the link on any device, such as your phone.</li>
          <li>Not there after a few minutes? Check your spam or junk folder.</li>
          <li>Wrong email? Go back and sign up again with the right one.</li>
        </ul>
        <Button variant="outline" className="w-full" onClick={() => setSentTo(null)}>
          Back to sign up
        </Button>
        <p className="text-center text-sm text-muted-foreground">
          Already confirmed?{" "}
          <Link
            href={redirectTo ? `/login?redirectTo=${encodeURIComponent(redirectTo)}` : "/login"}
            className="font-medium text-primary hover:underline"
          >
            Sign in
          </Link>
        </p>
      </AuthPanel>
    );
  }

  const field = "h-11 rounded-full px-5";

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-4xl font-bold tracking-tight text-foreground">Create your account</h1>
        <p className="text-4xl font-bold tracking-tight text-muted-foreground/50">Start moving forward</p>
      </div>

      <div className="space-y-4">
        <LinkedInButton mode="signup" next={redirectTo} className="h-11 rounded-full" />

        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="h-px flex-1 bg-border" />
          or
          <span className="h-px flex-1 bg-border" />
        </div>

        <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="email" className="sr-only">
              Email
            </Label>
            <Input id="email" type="email" placeholder="Email address" autoComplete="email" className={field} {...register("email")} />
            {errors.email && <p className="px-2 text-sm text-destructive">{errors.email.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="password" className="sr-only">
              Password
            </Label>
            <Input
              id="password"
              type="password"
              placeholder="Password (at least 8 characters)"
              autoComplete="new-password"
              className={field}
              {...register("password")}
            />
            {errors.password && <p className="px-2 text-sm text-destructive">{errors.password.message}</p>}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="confirmPassword" className="sr-only">
              Confirm password
            </Label>
            <Input
              id="confirmPassword"
              type="password"
              placeholder="Confirm password"
              autoComplete="new-password"
              className={field}
              {...register("confirmPassword")}
            />
            {errors.confirmPassword && <p className="px-2 text-sm text-destructive">{errors.confirmPassword.message}</p>}
          </div>

          <Button type="submit" className="h-11 w-full rounded-full" disabled={loading}>
            {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
            Create account
          </Button>
        </form>

        <p className="text-xs text-muted-foreground">
          By signing up, you agree to our{" "}
          <Link href="/terms" className="underline hover:text-foreground">
            Terms of Service
          </Link>{" "}
          and{" "}
          <Link href="/privacy" className="underline hover:text-foreground">
            Privacy Policy
          </Link>
          .
        </p>
      </div>

      <p className="text-sm text-muted-foreground">
        Already have an account?{" "}
        <Link
          href={redirectTo ? `/login?redirectTo=${encodeURIComponent(redirectTo)}` : "/login"}
          className="font-medium text-primary hover:underline"
        >
          Sign in
        </Link>
      </p>
    </div>
  );
}
