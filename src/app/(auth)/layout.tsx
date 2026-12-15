import type { ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";

/** Signed-out screens: a single centred column, readable on a 320px phone. */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-10">
      <div className="mx-auto flex w-full max-w-md items-center justify-between py-2">
        <Brand />
        <ThemeToggle />
      </div>
      <main id="main-content" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">
        {children}
      </main>
    </div>
  );
}
