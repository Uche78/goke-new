"use client";

import { useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { ArrowLeft, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { createClient } from "@/lib/supabase/client";

const schema = z.object({
  email: z.email("Please enter a valid email"),
});

type FormData = z.infer<typeof schema>;

function BackToSignIn() {
  return (
    <Link
      href="/login"
      className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
    >
      <ArrowLeft size={14} />
      Back to sign in
    </Link>
  );
}

export function ForgotPasswordForm() {
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<FormData>({ resolver: zodResolver(schema) });

  const onSubmit = async (data: FormData) => {
    setLoading(true);
    const supabase = createClient();
    const { error } = await supabase.auth.resetPasswordForEmail(data.email, {
      redirectTo: `${window.location.origin}/auth/callback?next=/update-password`,
    });

    if (error) {
      toast.error(error.message);
      setLoading(false);
      return;
    }

    setSentTo(data.email);
    setLoading(false);
  };

  if (sentTo) {
    return (
      <div className="space-y-8">
        <div className="space-y-4">
          <div className="flex h-12 w-12 items-center justify-center rounded-full bg-accent/10">
            <MailCheck size={24} strokeWidth={1.5} className="text-accent" />
          </div>
          <div>
            <h1 className="text-4xl font-bold tracking-tight text-foreground">Check your email</h1>
            <p className="text-4xl font-bold tracking-tight text-muted-foreground/50">Your link is on its way</p>
          </div>
          <p className="text-[15px] leading-relaxed text-muted-foreground">
            If there&apos;s a Goke account for <span className="font-medium text-foreground">{sentTo}</span>, we&apos;ve
            sent it a link to reset the password.
          </p>
        </div>

        <ul className="space-y-2 rounded-2xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          <li>The link works once and expires in an hour.</li>
          <li>You can open it on any device, such as your phone.</li>
          <li>Not there after a few minutes? Check your spam or junk folder.</li>
        </ul>

        <div className="space-y-4">
          <Button variant="outline" className="h-11 w-full rounded-full" onClick={() => setSentTo(null)}>
            Use a different email or send again
          </Button>
          <BackToSignIn />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8">
      <div>
        <h1 className="text-4xl font-bold tracking-tight text-foreground">Forgot your password?</h1>
        <p className="text-4xl font-bold tracking-tight text-muted-foreground/50">Let&apos;s get you back in</p>
      </div>

      <p className="text-[15px] leading-relaxed text-muted-foreground">
        Enter the email you sign in with and we&apos;ll send you a link to choose a new password.
      </p>

      <form onSubmit={handleSubmit(onSubmit)} className="space-y-3">
        <div className="space-y-1.5">
          <Label htmlFor="email" className="sr-only">
            Email
          </Label>
          <Input
            id="email"
            type="email"
            placeholder="Email address"
            autoComplete="email"
            className="h-11 rounded-full px-5"
            {...register("email")}
          />
          {errors.email && <p className="px-2 text-sm text-destructive">{errors.email.message}</p>}
        </div>

        <Button type="submit" className="h-11 w-full rounded-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Send reset link
        </Button>
      </form>

      <BackToSignIn />
    </div>
  );
}
