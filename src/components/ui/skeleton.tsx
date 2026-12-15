import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

/** Neutral loading placeholder. Never render stale data from another ledger behind it (spec §3.3). */
export function Skeleton({ className, ...props }: ComponentProps<"div">) {
  return (
    <div
      aria-hidden="true"
      className={cn("animate-pulse rounded-md bg-muted", className)}
      {...props}
    />
  );
}
