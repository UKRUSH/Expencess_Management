"use client";

import { WifiOff } from "lucide-react";
import { useOffline } from "next/offline";
import { useEffect } from "react";

/**
 * Registers the service worker (production, secure contexts only) and shows
 * an offline banner (spec §8). While offline, Next.js holds navigations and
 * Server Actions pending and retries them once the connection returns
 * (experimental.useOffline), so nothing ever looks saved before it is:
 * buttons keep showing "Saving…" until the server confirms.
 */
export function PwaClient() {
  const offline = useOffline();

  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator) || !window.isSecureContext) return;
    navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
      // Installability and offline page are progressive enhancements: the app works without them.
    });
  }, []);

  if (!offline) return null;
  return (
    // Floats above the phone's bottom navigation (desktop: bottom of the window) and never
    // intercepts taps, so the top bar, menus and forms stay usable while offline.
    <div role="status" aria-live="polite"
      className="pointer-events-none fixed inset-x-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 mx-auto flex max-w-xl items-start gap-2 rounded-xl bg-foreground px-4 py-3 text-sm font-medium text-background shadow-lg lg:bottom-6">
      <WifiOff className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>You&apos;re offline. Anything you save waits and is sent when the connection returns; it&apos;s saved only when you see it confirmed.</span>
    </div>
  );
}
