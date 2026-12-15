"use client";

import Link from "next/link";
import { useActionState } from "react";
import { type AuthFormState, requestPasswordResetAction } from "@/app/(auth)/actions";
import { FieldError, FormMessage } from "@/components/forms/form-message";
import { SubmitButton } from "@/components/forms/submit-button";
import { buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function ForgotPasswordForm() {
  const [state, formAction] = useActionState<AuthFormState, FormData>(requestPasswordResetAction, {});

  if (state.done) {
    return (
      <div className="flex flex-col gap-5">
        <FormMessage notice="If an account uses that email, we've sent a link to choose a new password. It works once, for 30 minutes. Check your spam folder if it doesn't arrive." />
        <Link href="/login" className={buttonVariants({ variant: "outline", size: "lg" })}>
          Back to sign in
        </Link>
      </div>
    );
  }

  const emailError = state.fieldErrors?.email;
  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      <FormMessage error={state.error} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          inputMode="email"
          autoComplete="username"
          autoCapitalize="none"
          spellCheck={false}
          required
          defaultValue={state.email ?? ""}
          aria-invalid={emailError ? true : undefined}
          aria-describedby={emailError ? "email-error" : undefined}
        />
        <FieldError id="email-error" message={emailError} />
      </div>
      <SubmitButton size="lg" pendingLabel="Sending…">
        Send reset link
      </SubmitButton>
      <Link href="/login" className="text-center text-sm font-semibold text-primary-text hover:underline">
        Back to sign in
      </Link>
    </form>
  );
}
