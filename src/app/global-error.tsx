"use client";

import "./globals.css";

/** Last-resort boundary when the root layout itself fails. Never shows error details. */
export default function GlobalError({
  retry,
}: {
  error: Error & { digest?: string };
  retry: () => void;
}) {
  return (
    <html lang="en">
      <body className="flex min-h-dvh flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="max-w-sm text-muted-foreground">
          The application couldn&apos;t load. Nothing was changed. Please try again.
        </p>
        <button
          type="button"
          onClick={() => retry()}
          className="h-11 rounded-full bg-primary-solid px-5 font-semibold text-primary-solid-foreground"
        >
          Try again
        </button>
      </body>
    </html>
  );
}
