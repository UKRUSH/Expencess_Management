import type { Metadata } from "next";
import { Suspense } from "react";
import { TokenPasswordContent } from "@/app/(auth)/token-page";
import { AuthCard, AuthFormSkeleton } from "@/components/forms/auth-card";

export const metadata: Metadata = { title: "Accept invitation", referrer: "no-referrer" };

export default function AcceptInvitePage({ searchParams }: PageProps<"/accept-invite">) {
  return (
    <AuthCard title="Set up your account" description="Choose the password you'll use to sign in.">
      <Suspense fallback={<AuthFormSkeleton />}>
        <TokenPasswordContent purpose="invite" searchParams={searchParams} />
      </Suspense>
    </AuthCard>
  );
}
