import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/**
 * Text input. 16px minimum text (no iOS focus zoom) and 44px height.
 * Pass `aria-invalid` and `aria-describedby` for accessible error messages.
 */
export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
  return (
    <input
      type={type}
      className={cn(
        "h-11 w-full min-w-0 rounded-md border border-border bg-input px-4 text-base text-foreground",
        "placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50",
        "aria-invalid:border-destructive-text",
        className,
      )}
      {...props}
    />
  );
}
