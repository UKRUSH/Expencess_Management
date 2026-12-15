import type { Metadata } from "next";
import { Suspense } from "react";
import { ChangePasswordForm, DisplayNameForm, SignOutButtons } from "@/app/(protected)/settings/account-forms";
import { PageHeader } from "@/components/layout/page-header";
import { ThemeSelector } from "@/components/layout/theme-toggle";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { requireUser } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, appearance and security." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <AccountSettings />
      </Suspense>
      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>Saved on this device. System follows your phone or computer setting.</CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeSelector />
        </CardContent>
      </Card>
    </>
  );
}

async function AccountSettings() {
  const user = await requireUser();
  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Signed in as {user.email}</CardDescription>
        </CardHeader>
        <CardContent>
          <DisplayNameForm displayName={user.displayName === user.email ? "" : user.displayName} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Forgot it? Sign out and use &ldquo;Forgot password?&rdquo; on the sign-in page.</CardDescription>
        </CardHeader>
        <CardContent>
          <ChangePasswordForm email={user.email} />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Sign out</CardTitle>
          <CardDescription>
            Lost a phone or used a shared computer? &ldquo;Sign out on all devices&rdquo; ends every session at once.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <SignOutButtons />
        </CardContent>
      </Card>
    </>
  );
}
