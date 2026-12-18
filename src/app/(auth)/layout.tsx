import { BookOpen } from "lucide-react";
import type { ReactNode } from "react";
import { Brand } from "@/components/layout/brand";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { APP_DESCRIPTION, APP_NAME } from "@/lib/config/app";

/**
 * Signed-out screens. Phones and tablets get a single centred column, readable
 * on a 320px screen; wide screens add a quiet brand panel on the left
 * (decoration only, so it is hidden from screen readers).
 */
export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh bg-background">
      <aside className="auth-hero hidden w-[42%] max-w-2xl flex-col justify-between p-12 lg:flex" aria-hidden="true">
        <div className="flex items-center gap-2.5 font-semibold">
          <span className="flex size-9 items-center justify-center rounded-xl bg-white/15">
            <BookOpen className="size-5" />
          </span>
          <span className="text-lg tracking-tight">{APP_NAME}</span>
        </div>

        <div className="flex max-w-md flex-col gap-4">
          <p className="text-4xl leading-tight font-bold tracking-tight text-balance">
            Every rupee accounted for, without the paperwork.
          </p>
          <p className="text-base text-white/80">{APP_DESCRIPTION}</p>
        </div>

        <p className="text-sm text-white/65">Amounts in LKR · Times in Asia/Colombo</p>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[max(1.5rem,env(safe-area-inset-bottom))] sm:px-6">
        <div className="mx-auto flex w-full max-w-md items-center justify-between py-2">
          <Brand className="lg:invisible" />
          <ThemeToggle />
        </div>
        <main id="main-content" className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center py-6">
          {children}
        </main>
      </div>
    </div>
  );
}
