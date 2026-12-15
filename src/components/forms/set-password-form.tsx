"use client";

import { useActionState } from "react";
import { type AuthFormState, setPasswordAction } from "@/app/(auth)/actions";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Label } from "@/components/ui/label";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";

/** Choose a password from an invite or reset link. The token travels in a hidden field. */
export function SetPasswordForm({ purpose, token, email }: { purpose: "invite" | "reset"; token: string; email: string }) {
  const [state, formAction] = useActionState<AuthFormState, FormData>(setPasswordAction, {});
  const passwordError = state.fieldErrors?.password;
  const confirmError = state.fieldErrors?.confirm;

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormMessage error={state.error} />
      <input type="hidden" name="purpose" value={purpose} />
      <input type="hidden" name="token" value={token} />
      {/* Lets password managers save the new password for the right account. */}
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      <div className="flex flex-col gap-2">
        <Label htmlFor="password">New password</Label>
        <PasswordInput
          id="password"
          name="password"
          autoComplete="new-password"
          required
          minLength={PASSWORD_MIN_LENGTH}
          aria-invalid={passwordError ? true : undefined}
          aria-describedby={passwordError ? "password-error password-hint" : "password-hint"}
        />
        <p id="password-hint" className="text-sm text-muted-foreground">
          At least {PASSWORD_MIN_LENGTH} characters. A short sentence is easy to remember and hard to guess.
        </p>
        <FieldError id="password-error" message={passwordError} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="confirm">Repeat new password</Label>
        <PasswordInput
          id="confirm"
          name="confirm"
          autoComplete="new-password"
          required
          aria-invalid={confirmError ? true : undefined}
          aria-describedby={confirmError ? "confirm-error" : undefined}
        />
        <FieldError id="confirm-error" message={confirmError} />
      </div>
      <SubmitButton size="lg" pendingLabel="Saving…">
        Save password
      </SubmitButton>
    </form>
  );
}
