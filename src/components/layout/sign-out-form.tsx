"use client";

import type { ReactNode } from "react";
import { signOutAction, signOutEverywhereAction } from "@/app/(protected)/account-actions";

/**
 * Sign out, then load the login page with a FULL page load (spec §14: clear
 * in-memory state after logout). A soft navigation would keep the client
 * router's cached private pages in memory, reachable with Back.
 */
export function SignOutForm({ everywhere = false, className, children }: { everywhere?: boolean; className?: string; children: ReactNode }) {
  return (
    <form
      className={className}
      action={async () => {
        await (everywhere ? signOutEverywhereAction() : signOutAction());
        window.location.replace(everywhere ? "/login?notice=signed-out-everywhere" : "/login?notice=signed-out");
      }}
    >
      {children}
    </form>
  );
}
