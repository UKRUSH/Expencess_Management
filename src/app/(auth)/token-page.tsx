import Link from "next/link";
import { FormMessage } from "@/components/forms/form-message";
import { SetPasswordForm } from "@/components/forms/set-password-form";
import { buttonVariants } from "@/components/ui/button";
import { callApi, withDb } from "@/lib/db/transaction";

/**
 * Shared body of /accept-invite and /reset-password: validates the link's
 * token on the server, then shows the set-password form or a clear dead end.
 */
export async function TokenPasswordContent({
  purpose,
  searchParams,
}: {
  purpose: "invite" | "reset";
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const raw = (await searchParams).token;
  const token = (Array.isArray(raw) ? raw[0] : raw) ?? "";
  const target = /^[0-9a-f]{64}$/.test(token)
    ? await withDb(null, (db) =>
        callApi<{ email: string; display_name: string } | null>(db, "check_auth_token", token, purpose),
      )
    : null;

  if (!target) {
    return (
      <div className="flex flex-col gap-5">
        <FormMessage
          error={
            purpose === "invite"
              ? "This invitation link is invalid, already used or expired. Ask your administrator for a new one."
              : "This reset link is invalid, already used or expired. Request a new one."
          }
        />
        <Link
          href={purpose === "invite" ? "/login" : "/forgot-password"}
          className={buttonVariants({ variant: "outline", size: "lg" })}
        >
          {purpose === "invite" ? "Go to sign in" : "Request a new link"}
        </Link>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <p className="text-sm text-muted-foreground">
        {purpose === "invite" ? "Welcome" : "Account"}: <span className="font-semibold text-foreground">{target.display_name || target.email}</span>{" "}
        ({target.email})
      </p>
      <SetPasswordForm purpose={purpose} token={token} email={target.email} />
    </div>
  );
}
