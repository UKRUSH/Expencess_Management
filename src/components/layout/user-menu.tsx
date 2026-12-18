"use client";

import { LogOut, Settings } from "lucide-react";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { SignOutForm } from "@/components/layout/sign-out-form";

/** Top-bar profile menu: name, Settings, Sign out (spec §3.2). */
export function UserMenu({ displayName, email }: { displayName: string; email: string }) {
  const [open, setOpen] = useState(false);
  const menuId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const initial = displayName.trim().charAt(0).toUpperCase() || "?";

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative">
      <button
        ref={buttonRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls={menuId}
        aria-label={`Account menu for ${displayName}`}
        className="flex size-11 items-center justify-center rounded-full transition-transform hover:scale-105 aria-expanded:scale-105"
      >
        <span className="avatar-ring grid size-9 place-items-center rounded-full text-sm font-bold" aria-hidden="true">
          {initial}
        </span>
      </button>
      {open ? (
        <div
          id={menuId}
          className="menu-pop absolute right-0 z-50 mt-2 w-72 origin-top-right overflow-hidden rounded-2xl border border-border bg-popover text-popover-foreground shadow-lg"
        >
          <div className="flex items-center gap-3 border-b border-border bg-muted/40 px-4 py-3">
            <span className="avatar-ring grid size-10 shrink-0 place-items-center rounded-full font-bold" aria-hidden="true">
              {initial}
            </span>
            <div className="min-w-0">
              <p className="truncate font-semibold">{displayName}</p>
              <p className="truncate text-sm text-muted-foreground">{email}</p>
            </div>
          </div>
          <div className="flex flex-col p-2">
            <Link
              href="/settings"
              onClick={() => setOpen(false)}
              className="flex h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-colors hover:bg-accent"
            >
              <Settings className="size-5 text-muted-foreground" aria-hidden="true" />
              Settings
            </Link>
            <SignOutForm>
              <button
                type="submit"
                className="flex h-11 w-full items-center gap-3 rounded-xl px-3 text-left text-sm font-medium text-destructive-text transition-colors hover:bg-destructive-text/10"
              >
                <LogOut className="size-5" aria-hidden="true" />
                Sign out
              </button>
            </SignOutForm>
          </div>
        </div>
      ) : null}
    </div>
  );
}
