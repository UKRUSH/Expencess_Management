"use client";

import { useFormStatus } from "react-dom";
import { Button, type ButtonProps } from "@/components/ui/button";

/** Submit button that disables itself while the form is pending (no double submits). */
export function SubmitButton({ children, pendingLabel, disabled, ...props }: ButtonProps & { pendingLabel: string }) {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" {...props} disabled={pending || disabled} aria-disabled={pending}>
      {pending ? pendingLabel : children}
    </Button>
  );
}
