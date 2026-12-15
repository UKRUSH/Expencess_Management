"use client";

import { ErrorState } from "@/components/feedback/error-state";
import { Button } from "@/components/ui/button";

/** Route-level error boundary for the signed-in area. Shows no technical details. */
export default function ProtectedError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <ErrorState
      description="This page couldn't be loaded. Nothing was changed. Please try again."
      action={<Button onClick={() => retry()}>Try again</Button>}
    />
  );
}
