import { BookOpen } from "lucide-react";
import Link from "next/link";
import { APP_NAME } from "@/lib/config/app";
import { cn } from "@/lib/utils";

/** Working-name wordmark. A neutral book glyph stands in until a logo is approved (spec §13, §18). */
export function Brand({
  className,
  collapsible = false,
}: {
  className?: string;
  /** Hide the wordmark when the desktop sidebar is collapsed. */
  collapsible?: boolean;
}) {
  return (
    <Link
      href="/dashboard"
      className={cn("flex items-center gap-2.5 rounded-full font-semibold", className)}
    >
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-primary-solid text-primary-solid-foreground">
        <BookOpen className="size-5" aria-hidden="true" />
      </span>
      <span className={cn("text-base", collapsible && "sidebar-collapsed:sr-only")}>
        {APP_NAME}
      </span>
    </Link>
  );
}
