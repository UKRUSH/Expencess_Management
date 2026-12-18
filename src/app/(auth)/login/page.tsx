import { BookOpen } from "lucide-react";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/app/(auth)/login/login-form";
import { AuthCard, AuthFormSkeleton } from "@/components/forms/auth-card";
import { getCurrentUser } from "@/lib/auth/session";
import { safeRedirectPath } from "@/lib/auth/redirects";

export const metadata: Metadata = { title: "Sign in" };

const NOTICES: Record<string, string> = {
  "signed-out": "You have signed out.",
  "password-set": "Your password is set. Sign in to continue.",
  "password-reset": "Your password was changed. Sign in with your new password.",
  "password-changed": "Your password was changed. Sign in with your new password.",
  "signed-out-everywhere": "You have been signed out on all devices.",
};

export default function LoginPage({ searchParams }: PageProps<"/login">) {
  return (
    <AuthCard
      title="Sign in"
      description="Welcome back. Sign in to open your ledgers."
      icon={BookOpen}
      footer={<>Clergy Ledger is private. Accounts are created by invitation from your administrator.</>}
    >
      <Suspense fallback={<AuthFormSkeleton />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}

async function LoginContent({ searchParams }: { searchParams: PageProps<"/login">["searchParams"] }) {
  const params = await searchParams;
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);
  const next = safeRedirectPath(first(params.next));

  // Already signed in with a valid session: go straight on.
  if (await getCurrentUser()) redirect(next);

  return <LoginForm next={next} notice={NOTICES[first(params.notice) ?? ""] ?? null} />;
}
