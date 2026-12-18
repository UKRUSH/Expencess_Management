"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import { useEffect, useRef } from "react";
import { cn } from "@/lib/utils";

/**
 * Top-bar search: opens History filtered by the words typed (server-side
 * search over title, notes and reference). Press "/" anywhere to jump here.
 */
export function TopSearch({ className }: { className?: string }) {
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true']")) return;
      // Only when the box is actually shown (wide screens).
      if (!inputRef.current || inputRef.current.offsetParent === null) return;
      event.preventDefault();
      inputRef.current.focus();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <Form action="/transactions" role="search" aria-label="Search records" className={cn("relative w-full", className)}>
      <Search className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
      <input
        ref={inputRef}
        id="top-search"
        name="q"
        type="search"
        inputMode="search"
        maxLength={100}
        autoComplete="off"
        aria-label="Search records"
        aria-keyshortcuts="/"
        placeholder="Search records…"
        className={cn(
          "peer h-11 w-full rounded-full border border-border bg-muted/60 pr-12 pl-10 text-sm text-foreground transition-colors",
          "placeholder:text-muted-foreground hover:bg-muted focus:bg-background",
        )}
      />
      <kbd
        className="pointer-events-none absolute top-1/2 right-3 grid h-6 min-w-6 -translate-y-1/2 place-items-center rounded-md border border-border bg-background px-1.5 font-sans text-xs text-muted-foreground peer-focus:hidden"
        aria-hidden="true"
      >
        /
      </kbd>
    </Form>
  );
}
