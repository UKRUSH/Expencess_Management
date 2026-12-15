"use client";

import { useCallback, useLayoutEffect, useSyncExternalStore } from "react";
import { STORAGE_KEYS } from "@/lib/config/app";
import {
  isThemePreference,
  type SidebarState,
  type ThemePreference,
} from "@/lib/theme/preferences";

const CHANGE_EVENT = "clergy-ledger:preference-change";
const DARK_QUERY = "(prefers-color-scheme: dark)";

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the preference still applies for this page view.
  }
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

function readTheme(): ThemePreference {
  const value = readStorage(STORAGE_KEYS.theme);
  return isThemePreference(value) ? value : "system";
}

export function applyTheme(preference: ThemePreference): void {
  const dark =
    preference === "dark" ||
    (preference === "system" && window.matchMedia(DARK_QUERY).matches);
  document.documentElement.classList.toggle("dark", dark);
}

/**
 * Theme preference hook. The server snapshot is "system"; after hydration the
 * stored value is read. The <html> class itself was already set before paint.
 */
export function useThemePreference(): [
  ThemePreference,
  (next: ThemePreference) => void,
] {
  const preference = useSyncExternalStore<ThemePreference>(subscribe, readTheme, () => "system");

  // Re-apply on mount (React dev remounts reset <html> attributes) and follow
  // OS changes while the preference is "system". Reads storage, not `preference`:
  // during hydration `preference` is still the server snapshot.
  useLayoutEffect(() => {
    applyTheme(readTheme());
    if (preference !== "system") return;
    const media = window.matchMedia(DARK_QUERY);
    const onChange = () => applyTheme("system");
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [preference]);

  const setPreference = useCallback((next: ThemePreference) => {
    applyTheme(next);
    writeStorage(STORAGE_KEYS.theme, next);
  }, []);

  return [preference, setPreference];
}

function readSidebar(): SidebarState {
  return readStorage(STORAGE_KEYS.sidebar) === "collapsed" ? "collapsed" : "expanded";
}

function applySidebar(state: SidebarState): void {
  if (state === "collapsed") {
    document.documentElement.setAttribute("data-sidebar", "collapsed");
  } else {
    document.documentElement.removeAttribute("data-sidebar");
  }
}

/** Desktop sidebar collapsed state, persisted per device. */
export function useSidebarState(): [SidebarState, () => void] {
  const state = useSyncExternalStore<SidebarState>(subscribe, readSidebar, () => "expanded");

  useLayoutEffect(() => {
    applySidebar(readSidebar());
  }, [state]);

  const toggle = useCallback(() => {
    const next: SidebarState = readSidebar() === "collapsed" ? "expanded" : "collapsed";
    applySidebar(next);
    writeStorage(STORAGE_KEYS.sidebar, next);
  }, []);

  return [state, toggle];
}
