import Link from "next/link";
import { cn } from "@/lib/utils";

interface Segment {
  href: string;
  label: string;
  active: boolean;
  count?: number;
}

/**
 * Tab-like switch built from links (works without JavaScript and keeps the
 * choice in the URL). aria-current marks the selected segment.
 */
export function SegmentedLinks({ label, segments }: { label: string; segments: Segment[] }) {
  return (
    <nav aria-label={label}>
      <ul className="grid auto-cols-fr grid-flow-col gap-1 rounded-full border border-border bg-muted p-1">
        {segments.map((segment) => (
          <li key={segment.href}>
            <Link
              href={segment.href}
              aria-current={segment.active ? "page" : undefined}
              className={cn(
                "flex h-11 items-center justify-center gap-2 rounded-full px-3 text-sm font-medium transition-colors",
                segment.active
                  ? "bg-background font-semibold text-primary-text shadow-sm"
                  : "text-foreground hover:bg-background/60",
              )}
            >
              {segment.label}
              {segment.count !== undefined ? (
                <span className="tabular-nums text-muted-foreground">({segment.count})</span>
              ) : null}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
