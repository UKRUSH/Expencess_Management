import { ShieldAlert } from "lucide-react";
import Link from "next/link";
import { buttonVariants } from "@/components/ui/button";

/**
 * Shown when the server denies access. It does not say whether the record
 * exists (spec §11: 404/403 without revealing existence).
 */
export function PermissionDenied() {
  return (
    <div
      role="alert"
      className="flex flex-col items-center gap-3 rounded-xl border border-border bg-card px-6 py-10 text-center"
    >
      <ShieldAlert className="size-8 text-destructive-text" aria-hidden="true" />
      <h2 className="text-base font-semibold">You don&apos;t have access to this</h2>
      <p className="max-w-sm text-sm text-muted-foreground">
        This page isn&apos;t available to your account. If you think this is a mistake,
        contact your administrator.
      </p>
      <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
        Go to dashboard
      </Link>
    </div>
  );
}
