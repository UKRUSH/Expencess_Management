"use server";

import { revalidatePath } from "next/cache";
import { signOut } from "@/lib/auth/auth";
import { passwordProblem } from "@/lib/auth/password-policy";
import { getCurrentUser, identityOf } from "@/lib/auth/session";
import { classifyDbError } from "@/lib/db/errors";
import { callApi, withDb } from "@/lib/db/transaction";

/**
 * Account actions. Each re-reads and re-verifies the session itself
 * (never trusts the page that rendered the form), per spec §7.
 */

export interface AccountFormState {
  error?: string | null;
  notice?: string | null;
  /** Set after a password change: every session ended; the client then reloads to the login page. */
  signedOut?: boolean;
  fieldErrors?: Partial<Record<"display_name" | "current_password" | "password" | "confirm", string>>;
}

const field = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

/**
 * Ends this session. The caller (SignOutForm) then does a full page load to
 * the login page, so no private page stays in browser memory.
 */
export async function signOutAction(): Promise<void> {
  await signOut({ redirect: false });
}

export async function signOutEverywhereAction(): Promise<void> {
  const user = await getCurrentUser();
  if (user) {
    await withDb(identityOf(user), (db) => callApi(db, "sign_out_everywhere"));
  }
  await signOut({ redirect: false });
}

export async function updateDisplayNameAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Your session has ended. Please sign in again." };

  const displayName = field(formData, "display_name").trim().replace(/\s+/g, " ");
  if (displayName.length > 80) return { fieldErrors: { display_name: "Use up to 80 characters." } };

  try {
    // Direct update allowed for own preferences only (column grant + RLS).
    await withDb(identityOf(user), (db) =>
      db.query("update public.profiles set display_name = $1 where id = $2", [displayName, user.id]),
    );
  } catch (error) {
    const appError = classifyDbError(error);
    return appError.field === "display_name"
      ? { fieldErrors: { display_name: appError.message } }
      : { error: appError.message };
  }
  revalidatePath("/", "layout");
  return { notice: "Your name was saved." };
}

export async function changePasswordAction(
  _previous: AccountFormState,
  formData: FormData,
): Promise<AccountFormState> {
  const user = await getCurrentUser();
  if (!user) return { error: "Your session has ended. Please sign in again." };

  const current = field(formData, "current_password");
  const password = field(formData, "password");
  const confirm = field(formData, "confirm");

  if (!current) return { fieldErrors: { current_password: "Enter your current password." } };
  const problem = passwordProblem(password, user.email);
  if (problem) return { fieldErrors: { password: problem } };
  if (password !== confirm) return { fieldErrors: { confirm: "The two passwords do not match." } };

  let result: { ok: boolean; field?: string };
  try {
    result = await withDb(identityOf(user), (db) =>
      callApi<{ ok: boolean; field?: string }>(db, "change_password", current, password),
    );
  } catch (error) {
    const appError = classifyDbError(error);
    if (appError.field === "password") return { fieldErrors: { password: appError.message } };
    return { error: appError.message };
  }
  if (!result.ok) return { fieldErrors: { current_password: "Your current password is not correct." } };

  // The database bumped the session version: every session, including this one, is now
  // invalid. Signing out here would refresh the page into a plain redirect to /login and
  // lose the notice; the form instead does a full page load to /login?notice=password-changed.
  return { signedOut: true };
}
