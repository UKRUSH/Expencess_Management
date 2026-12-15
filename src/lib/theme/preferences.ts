/**
 * Per-device display preferences: theme (System/Light/Dark) and the desktop
 * sidebar collapsed state. Both are applied to <html> by an inline script before
 * first paint (no theme flash, spec §13), and kept in sync by small client hooks.
 *
 * Stored in localStorage: display preferences only, never financial data (spec §8).
 */
import { STORAGE_KEYS } from "@/lib/config/app";

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export function isThemePreference(value: unknown): value is ThemePreference {
  return THEME_PREFERENCES.includes(value as ThemePreference);
}

export type SidebarState = "expanded" | "collapsed";

/**
 * Runs synchronously in <head>. Must stay dependency-free ES5 and tolerate
 * blocked storage (private mode), which leaves the defaults in place.
 */
export const preferenceInitScript = `(function(){try{var d=document.documentElement;var t=localStorage.getItem(${JSON.stringify(STORAGE_KEYS.theme)});var dark=t==="dark"||(t!=="light"&&window.matchMedia("(prefers-color-scheme: dark)").matches);d.classList.toggle("dark",dark);if(localStorage.getItem(${JSON.stringify(STORAGE_KEYS.sidebar)})==="collapsed")d.setAttribute("data-sidebar","collapsed")}catch(e){}})()`;
