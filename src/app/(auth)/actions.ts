"use server";

import { AuthError, CredentialsSignin } from "next-auth";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { signIn } from "@/lib/auth/auth";
import { clientKeyFromHeaders } from "@/lib/auth/client-key";
import { passwordProblem } from "@/lib/auth/password-policy";
import { safeRedirectPath } from "@/lib/auth/redirects";
import { classifyDbError } from "@/lib/db/errors";
import { callApi, withDb } from "@/lib/db/transaction";
import { sendPasswordResetEmail } from "@/lib/mail";

export interface AuthFormState {
  error?: string | null;
  fieldErrors?: Partial<Record<"email" | "password" | "confirm", string>>;
  email?: string;
  done?: boolean;
}

const field = (formData: FormData, name: string) => {
  const value = formData.get(name);
  return typeof value === "string" ? value : "";
};

// -----------------------------------------------------------------------------
// Sign in
// -----------------------------------------------------------------------------
export async function loginAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const email = field(formData, "email").trim();
  const password = field(formData, "password");
  const redirectTo = safeRedirectPath(field(formData, "next"));

  if (!email || !password) {
    return { email, error: "Enter your email and password." };
  }

  try {
    await signIn("credentials", { email, password, redirectTo });
  } catch (error) {
    if (error instanceof AuthError) {
      if (error instanceof CredentialsSignin && error.code === "rate_limited") {
        return { email, error: "Too many attempts. Please wait 15 minutes and try again." };
      }
      if (error.type === "CredentialsSignin") {
        // Same message for unknown email and wrong password (no enumeration).
        return { email, error: "The email or password is not correct." };
      }
      return { email, error: "Sign-in failed. Please try again." };
    }
    throw error; // Next.js redirect on success
  }
  return { email };
}

// -----------------------------------------------------------------------------
// Forgot password: always the same neutral answer
// -----------------------------------------------------------------------------
export async function requestPasswordResetAction(
  _previous: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const email = field(formData, "email").trim();
  if (!email || email.length > 254 || !email.includes("@")) {
    return { email, fieldErrors: { email: "Enter the email address you sign in with." } };
  }

  try {
    const clientKey = clientKeyFromHeaders(await headers());
    const token = await withDb(null, (db) =>
      callApi<string | null>(db, "request_password_reset", email, clientKey),
    );
    if (token) await sendPasswordResetEmail(email.toLowerCase(), token);
  } catch (error) {
    // Log the failure without the address or token; the user sees the same reply.
    console.error("Password reset request failed:", classifyDbError(error).kind);
  }
  return { email, done: true };
}

// -----------------------------------------------------------------------------
// Set a password from an invite or reset link
// -----------------------------------------------------------------------------
export async function setPasswordAction(_previous: AuthFormState, formData: FormData): Promise<AuthFormState> {
  const purpose = field(formData, "purpose");
  if (purpose !== "invite" && purpose !== "reset") return { error: "This link is not valid." };
  const token = field(formData, "token");
  const email = field(formData, "email");
  const password = field(formData, "password");
  const confirm = field(formData, "confirm");

  const problem = passwordProblem(password, email);
  if (problem) return { fieldErrors: { password: problem } };
  if (password !== confirm) return { fieldErrors: { confirm: "The two passwords do not match." } };

  try {
    await withDb(null, (db) => callApi(db, "complete_password_token", token, purpose, password));
  } catch (error) {
    const appError = classifyDbError(error);
    if (appError.kind === "validation" && appError.field === "password") {
      return { fieldErrors: { password: appError.message } };
    }
    return { error: appError.kind === "validation" ? appError.message : "Something went wrong. Please try again." };
  }
  redirect(`/login?notice=${purpose === "invite" ? "password-set" : "password-reset"}`);
}
