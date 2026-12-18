import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";

export function AuthCard({
  title,
  description,
  icon: Icon,
  footer,
  children,
}: {
  title: string;
  description?: string;
  /** Optional glyph shown in a brand tile above the title. */
  icon?: LucideIcon;
  /** Optional quiet line under the card body (help text, links). */
  footer?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card className="auth-card auth-rise bg-background dark:bg-card">
      <CardHeader className="gap-2 pt-7 sm:pt-8">
        {Icon ? (
          <span className="brand-tile mb-2 flex size-12 items-center justify-center rounded-2xl shadow-sm">
            <Icon className="size-6" aria-hidden="true" />
          </span>
        ) : null}
        <h1 className="text-2xl font-bold tracking-tight sm:text-[1.75rem]">{title}</h1>
        {description ? <CardDescription className="text-base leading-relaxed">{description}</CardDescription> : null}
      </CardHeader>
      <CardContent className="sm:pb-8">{children}</CardContent>
      {footer ? (
        <div className="border-t border-border px-5 py-4 text-center text-sm text-muted-foreground sm:px-6">{footer}</div>
      ) : null}
    </Card>
  );
}

export function AuthFormSkeleton() {
  return (
    <div role="status" className="flex flex-col gap-5">
      <span className="sr-only">Loading…</span>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-16" />
        <Skeleton className="h-12 w-full" />
      </div>
      <div className="flex flex-col gap-2">
        <Skeleton className="h-4 w-20" />
        <Skeleton className="h-12 w-full" />
      </div>
      <Skeleton className="h-12 w-full rounded-full" />
    </div>
  );
}
