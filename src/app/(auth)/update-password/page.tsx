import type { Metadata } from "next";
import Link from "next/link";
import { getSessionUser } from "@/lib/org/access";
import { UpdatePasswordForm } from "@/components/auth/update-password-form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export const metadata: Metadata = {
  title: "Set a New Password",
  description: "Choose a new password for your Goke account",
  robots: { index: false, follow: false },
};

// Reached from the password-reset email: /auth/callback exchanges the link's
// code for a session, then redirects here. Without that session the link has
// expired or was already used, so send the user back to request a new one.
export default async function UpdatePasswordPage() {
  const user = await getSessionUser();

  if (!user) {
    return (
      <Card className="w-full max-w-md">
        <CardHeader className="space-y-1">
          <CardTitle className="text-2xl font-bold">Link expired</CardTitle>
          <CardDescription>
            This password reset link has expired or has already been used.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-center">
          <Link href="/forgot-password" className="text-sm font-medium text-accent hover:underline">
            Request a new reset link
          </Link>
        </CardContent>
      </Card>
    );
  }

  return <UpdatePasswordForm email={user.email ?? null} />;
}
