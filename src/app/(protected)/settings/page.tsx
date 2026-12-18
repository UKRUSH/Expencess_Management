import { KeyRound, LogOut, type LucideIcon, Palette, Smartphone, UserRound } from "lucide-react";
import type { Metadata } from "next";
import { Suspense } from "react";
import { ChangePasswordForm, DisplayNameForm, SignOutButtons } from "@/app/(protected)/settings/account-forms";
import { PageHeader } from "@/components/layout/page-header";
import { ThemeSelector } from "@/components/layout/theme-toggle";
import { InstallCard } from "@/components/pwa/install-card";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { getLedgerContext } from "@/lib/finance/ledger-context";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Settings" };

const SECTIONS = [
  { id: "profile", label: "Profile", icon: UserRound },
  { id: "password", label: "Password", icon: KeyRound },
  { id: "appearance", label: "Appearance", icon: Palette },
  { id: "install", label: "Install on your phone", icon: Smartphone },
  { id: "sign-out", label: "Sign out", icon: LogOut },
] as const;

export default function SettingsPage() {
  return (
    <>
      <PageHeader title="Settings" description="Your profile, appearance and security." />
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <SettingsContent />
      </Suspense>
    </>
  );
}

async function SettingsContent() {
  const { user, ledgers } = await getLedgerContext();
  const name = user.displayName && user.displayName !== user.email ? user.displayName : "";
  const initial = (name || user.email).trim().charAt(0).toUpperCase();

  return (
    <div className="grid items-start gap-4 lg:grid-cols-3">
      <aside className="flex flex-col gap-4 lg:sticky lg:top-24">
        <section aria-label="Your account" className="dash-hero dash-rise flex flex-col gap-4 rounded-2xl p-5 sm:p-6" style={{ "--rise": 0 } as React.CSSProperties}>
          <div className="flex items-center gap-4">
            <span className="grid size-14 shrink-0 place-items-center rounded-full bg-white/15 text-2xl font-bold ring-2 ring-white/30" aria-hidden="true">
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate text-lg font-semibold">{name || "Add your name"}</p>
              <p className="truncate text-sm text-white/90">{user.email}</p>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-semibold uppercase tracking-wide text-white/90">Your ledgers</p>
            <ul className="flex flex-wrap gap-2">
              {ledgers.length === 0 ? (
                <li className="text-sm text-white/90">None yet: ask the administrator.</li>
              ) : ledgers.map((ledger) => (
                <li key={ledger.id} className="rounded-full bg-white/12 px-3 py-1 text-sm ring-1 ring-white/20">
                  {ledger.name}{ledger.archivedAt ? " (archived)" : ""}
                </li>
              ))}
            </ul>
          </div>
        </section>

        <nav aria-label="On this page" className="hidden rounded-2xl border border-border bg-card p-2 lg:block">
          <ul className="flex flex-col">
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <li key={id}>
                <a href={`#${id}`} className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-accent">
                  <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
                  {label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </aside>

      <div className="flex flex-col gap-4 lg:col-span-2">
        <Section id="profile" icon={UserRound} title="Profile" index={1}
          description="The name shown in the greeting and on your account menu.">
          <DisplayNameForm displayName={name} />
        </Section>
        <Section id="password" icon={KeyRound} title="Password" index={2}
          description={<>Changing it signs you out everywhere. Forgot it? Sign out and use &ldquo;Forgot password?&rdquo; on the sign-in page.</>}>
          <ChangePasswordForm email={user.email} />
        </Section>
        <Section id="appearance" icon={Palette} title="Appearance" index={3}
          description="Saved on this device. System follows your phone or computer setting.">
          <ThemeSelector />
        </Section>
        <Section id="install" icon={Smartphone} title="Install on your phone" index={4}
          description="Open Clergy Ledger from your home screen like an app.">
          <InstallCard />
        </Section>
        <Section id="sign-out" icon={LogOut} title="Sign out" index={5} tone="caution"
          description={<>Lost a phone or used a shared computer? &ldquo;Sign out on all devices&rdquo; ends every session at once.</>}>
          <SignOutButtons />
        </Section>
      </div>
    </div>
  );
}

function Section({ id, icon: Icon, title, description, index, tone = "default", children }: {
  id: string;
  icon: LucideIcon;
  title: string;
  description: React.ReactNode;
  index: number;
  tone?: "default" | "caution";
  children: React.ReactNode;
}) {
  return (
    <Card id={id} role="region" className={cn("dash-rise scroll-mt-24", tone === "caution" && "border-destructive-text/30")}
      style={{ "--rise": index } as React.CSSProperties} aria-labelledby={`${id}-title`}>
      <CardHeader className="flex-row items-start gap-3">
        <span className={cn("dash-chip size-10", tone === "caution" ? "dash-chip-expense" : "dash-chip-neutral")} aria-hidden="true">
          <Icon className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <CardTitle id={`${id}-title`}>{title}</CardTitle>
          <CardDescription>{description}</CardDescription>
        </div>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}
