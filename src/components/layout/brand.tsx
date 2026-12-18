import { BookOpen } from "lucide-react";
import Link from "next/link";
import { APP_NAME } from "@/lib/config/app";
import { cn } from "@/lib/utils";

/** Working-name wordmark. A neutral book glyph stands in until a logo is approved (spec §13, §18). */
export function Brand({
  className,
  collapsible = false,
  tagline,
}: {
  className?: string;
  /** Hide the wordmark when the desktop sidebar is collapsed. */
  collapsible?: boolean;
  /** Optional small line under the name. */
  tagline?: string;
}) {
  return (
    <Link
      href="/dashboard"
      className={cn("flex items-center gap-2.5 rounded-xl font-semibold", className)}
    >
      <span className="brand-tile flex size-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm">
        <BookOpen className="size-5" aria-hidden="true" />
      </span>
      <span className={cn("flex min-w-0 flex-col leading-tight", collapsible && "sidebar-collapsed:sr-only")}>
        <span className="text-base tracking-tight">{APP_NAME}</span>
        {tagline ? <span className="text-xs font-normal text-muted-foreground">{tagline}</span> : null}
      </span>
    </Link>
  );
}
