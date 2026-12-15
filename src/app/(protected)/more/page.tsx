import { ChevronRight, LogOut } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { signOutAction } from "@/app/(protected)/account-actions";
import { PageHeader } from "@/components/layout/page-header";
import { ThemeSelector } from "@/components/layout/theme-toggle";
import { Card, CardContent } from "@/components/ui/card";
import { MORE_NAV } from "@/lib/config/navigation";

export const metadata: Metadata = { title: "More" };

/** Mobile "More" tab: Accounts, Categories, Settings and Sign out (spec §3.2). */
export default function MorePage() {
  return (
    <>
      <PageHeader title="More" />
      <Card>
        <ul className="divide-y divide-border">
          {MORE_NAV.map(({ href, label, description, icon: Icon }) => (
            <li key={href}>
              <Link
                href={href}
                className="flex min-h-16 items-center gap-4 px-5 py-3 transition-colors first:rounded-t-xl hover:bg-accent"
              >
                <Icon className="size-6 shrink-0 text-primary-text" aria-hidden="true" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="font-semibold">{label}</span>
                  <span className="text-sm text-muted-foreground">{description}</span>
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      </Card>
      <Card>
        <CardContent className="pt-5 sm:pt-6">
          <ThemeSelector />
        </CardContent>
      </Card>
      <Card>
        <form action={signOutAction}>
          <button
            type="submit"
            className="flex min-h-16 w-full items-center gap-4 rounded-xl px-5 py-3 text-left font-semibold transition-colors hover:bg-accent"
          >
            <LogOut className="size-6 shrink-0 text-destructive-text" aria-hidden="true" />
            Sign out
          </button>
        </form>
      </Card>
    </>
  );
}
