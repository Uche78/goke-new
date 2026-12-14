"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import { KeyRound, Loader2, MailCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { AuthPanel, BackToSignIn } from "@/components/auth/auth-panel";
import { createClient } from "@/lib/supabase/client";

const schema = z.object({
  email: z.email("Please enter a valid email"),
});

type FormData = z.infer<typeof schema>;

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
      <AuthPanel
        icon={MailCheck}
        title="Check your email"
        description={
          <>
            If there&apos;s a Goke account for <span className="font-medium text-foreground">{sentTo}</span>, we&apos;ve
            sent it a link to reset the password.
          </>
        }
      >
        <ul className="space-y-2 rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          <li>The link works once and expires in an hour.</li>
          <li>You can open it on any device, such as your phone.</li>
          <li>Not there after a few minutes? Check your spam or junk folder.</li>
        </ul>
        <Button variant="outline" className="w-full" onClick={() => setSentTo(null)}>
          Use a different email or send again
        </Button>
        <BackToSignIn />
      </AuthPanel>
    );
  }

  return (
    <AuthPanel
      icon={KeyRound}
      title="Forgot your password?"
      description="Enter the email you sign in with and we'll send you a link to choose a new one."
    >
      <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="email">Email</Label>
          <Input id="email" type="email" placeholder="you@example.com" autoComplete="email" {...register("email")} />
          {errors.email && <p className="text-sm text-destructive">{errors.email.message}</p>}
        </div>

        <Button type="submit" className="w-full" disabled={loading}>
          {loading && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
          Send reset link
        </Button>
      </form>
      <BackToSignIn />
    </AuthPanel>
  );
}
