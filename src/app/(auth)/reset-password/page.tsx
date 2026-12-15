import type { Metadata } from "next";
import { Suspense } from "react";
import { TokenPasswordContent } from "@/app/(auth)/token-page";
import { AuthCard, AuthFormSkeleton } from "@/components/forms/auth-card";

export const metadata: Metadata = { title: "Choose a new password", referrer: "no-referrer" };

export default function ResetPasswordPage({ searchParams }: PageProps<"/reset-password">) {
  return (
    <AuthCard title="Choose a new password" description="After saving, you'll be signed out on every device.">
      <Suspense fallback={<AuthFormSkeleton />}>
        <TokenPasswordContent purpose="reset" searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}
