"use client";

import { ArrowRight, LockKeyhole, Mail } from "lucide-react";
import Link from "next/link";
import { useActionState } from "react";
import { type AuthFormState, loginAction } from "@/app/(auth)/actions";
import { FormMessage } from "@/components/forms/form-message";
import { PasswordInput } from "@/components/forms/password-input";
import { SubmitButton } from "@/components/forms/submit-button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function LoginForm({ next, notice }: { next: string; notice: string | null }) {
  const [state, formAction] = useActionState<AuthFormState, FormData>(loginAction, {});
  const message = state.error ?? notice;

  return (
    <form action={formAction} className="flex flex-col gap-5" noValidate>
      {message ? (
        // Keyed so a new error replays the entrance animation.
        <div key={message} className="auth-message">
          <FormMessage error={state.error} notice={state.error ? null : notice} />
        </div>
      ) : null}
      <input type="hidden" name="next" value={next} />
      <div className="flex flex-col gap-2">
        <Label htmlFor="email">Email</Label>
        <div className="auth-field relative">
          <Mail className="auth-field-icon" aria-hidden="true" />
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
            className="h-12 pl-11"
          />
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="password">Password</Label>
          <Link
            href="/forgot-password"
            className="rounded-sm text-sm font-semibold text-primary-text underline-offset-4 hover:underline"
          >
            Forgot password?
          </Link>
        </div>
        <div className="auth-field relative">
          <LockKeyhole className="auth-field-icon" aria-hidden="true" />
          <PasswordInput id="password" name="password" autoComplete="current-password" required className="h-12 pl-11" />
        </div>
      </div>
      <SubmitButton size="lg" pendingLabel="Signing in…" className="auth-submit group mt-1 w-full">
        Sign in
        <ArrowRight className="size-5 transition-transform group-hover:translate-x-0.5" aria-hidden="true" />
      </SubmitButton>
    </form>
  );
}
