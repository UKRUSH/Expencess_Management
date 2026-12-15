import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

const alertVariants = cva(
  "flex gap-3 rounded-lg border p-4 text-sm [&>svg]:mt-0.5 [&>svg]:size-5 [&>svg]:shrink-0",
  {
    variants: {
      variant: {
        info: "border-border bg-accent text-foreground [&>svg]:text-primary-text",
        destructive: "border-destructive-text/40 bg-background text-foreground [&>svg]:text-destructive-text",
      },
    },
    defaultVariants: { variant: "info" },
  },
);

/** Inline message. Use role="alert" for errors that appear after an action. */
export function Alert({
  className,
  variant,
  ...props
}: ComponentProps<"div"> & VariantProps<typeof alertVariants>) {
  return <div className={cn(alertVariants({ variant }), className)} {...props} />;
}
