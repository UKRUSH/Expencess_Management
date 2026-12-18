"use client";

import { useActionState, useEffect } from "react";
import {
  type AccountFormState,
  changePasswordAction,
  updateDisplayNameAction,
} from "@/app/(protected)/account-actions";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { SignOutForm } from "@/components/layout/sign-out-form";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { PASSWORD_MIN_LENGTH } from "@/lib/auth/password-policy";
import { useField } from "@/lib/hooks/use-field";

export function DisplayNameForm({ displayName }: { displayName: string }) {
  const [state, formAction] = useActionState<AccountFormState, FormData>(updateDisplayNameAction, {});
  const name = useField(displayName);
  const error = state.fieldErrors?.display_name;
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.error} notice={state.notice} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="display_name">Your name</Label>
        <Input
          id="display_name"
          name="display_name"
          autoComplete="name"
          maxLength={80}
          {...name}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? "display_name-error" : undefined}
        />
        <FieldError id="display_name-error" message={error} />
      </div>
      <SubmitButton pendingLabel="Saving…" className="self-start">
        Save name
      </SubmitButton>
    </form>
  );
}

export function ChangePasswordForm({ email }: { email: string }) {
  const [state, formAction] = useActionState<AccountFormState, FormData>(changePasswordAction, {});
  const errors = state.fieldErrors ?? {};
  useEffect(() => {
    // All sessions ended: full page load to the login page (clears in-memory state).
    if (state.signedOut) window.location.replace("/login?notice=password-changed");
  }, [state.signedOut]);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormMessage error={state.error} />
      <input type="email" name="email" value={email} autoComplete="username" readOnly hidden />
      <div className="flex flex-col gap-2">
        <Label htmlFor="current_password">Current password</Label>
        <PasswordInput
          id="current_password"
          name="current_password"
          autoComplete="current-password"
          aria-invalid={errors.current_password ? true : undefined}
          aria-describedby={errors.current_password ? "current_password-error" : undefined}
        />
        <FieldError id="current_password-error" message={errors.current_password} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="new_password">New password</Label>
        <PasswordInput
          id="new_password"
          name="password"
          autoComplete="new-password"
          minLength={PASSWORD_MIN_LENGTH}
          aria-invalid={errors.password ? true : undefined}
          aria-describedby={errors.password ? "new_password-error new_password-hint" : "new_password-hint"}
        />
        <p id="new_password-hint" className="text-sm text-muted-foreground">
          At least {PASSWORD_MIN_LENGTH} characters. You&apos;ll be signed out everywhere and asked to sign in again.
        </p>
        <FieldError id="new_password-error" message={errors.password} />
      </div>
      <div className="flex flex-col gap-2">
        <Label htmlFor="confirm_password">Repeat new password</Label>
        <PasswordInput
          id="confirm_password"
          name="confirm"
          autoComplete="new-password"
          aria-invalid={errors.confirm ? true : undefined}
          aria-describedby={errors.confirm ? "confirm_password-error" : undefined}
        />
        <FieldError id="confirm_password-error" message={errors.confirm} />
      </div>
      <SubmitButton pendingLabel="Changing…" className="self-start">
        Change password
      </SubmitButton>
    </form>
  );
}

export function SignOutButtons() {
  return (
    <div className="flex flex-col gap-3 sm:flex-row">
      <SignOutForm>
        <SubmitButton variant="outline" pendingLabel="Signing out…">
          Sign out
        </SubmitButton>
      </SignOutForm>
      <SignOutForm everywhere>
        <SubmitButton variant="ghost" pendingLabel="Signing out…">
          Sign out on all devices
        </SubmitButton>
      </SignOutForm>
    </div>
  );
}
