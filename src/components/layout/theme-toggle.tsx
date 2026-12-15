"use client";

import { Monitor, Moon, Sun, type LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { THEME_PREFERENCES, type ThemePreference } from "@/lib/theme/preferences";
import { useThemePreference } from "@/lib/theme/use-preferences";
import { cn } from "@/lib/utils";

const OPTIONS: Record<ThemePreference, { label: string; icon: LucideIcon }> = {
  system: { label: "System", icon: Monitor },
  light: { label: "Light", icon: Sun },
  dark: { label: "Dark", icon: Moon },
};

/** Compact top-bar button that cycles System, Light, Dark. */
export function ThemeToggle() {
  const [preference, setPreference] = useThemePreference();
  const index = THEME_PREFERENCES.indexOf(preference);
  const next = THEME_PREFERENCES[(index + 1) % THEME_PREFERENCES.length] ?? "system";
  const { label, icon: Icon } = OPTIONS[preference];

  return (
    <Button
      variant="ghost"
      size="icon"
      onClick={() => setPreference(next)}
      aria-label={`Theme: ${label}. Switch to ${OPTIONS[next].label}.`}
      title={`Theme: ${label}`}
    >
      <Icon aria-hidden="true" />
    </Button>
  );
}

/** Full System / Light / Dark selector with native radio semantics (Settings, More). */
export function ThemeSelector({ className }: { className?: string }) {
  const [preference, setPreference] = useThemePreference();

  return (
    <fieldset className={cn("flex flex-col gap-2", className)}>
      <legend className="mb-2 text-sm font-semibold">Theme</legend>
      <div className="grid grid-cols-3 gap-1 rounded-full border border-border bg-muted p-1">
        {THEME_PREFERENCES.map((value) => {
          const { label, icon: Icon } = OPTIONS[value];
          return (
            <label key={value} className="relative">
              <input
                type="radio"
                name="theme"
                value={value}
                checked={preference === value}
                onChange={() => setPreference(value)}
                className="peer sr-only"
              />
              <span
                className={cn(
                  "flex h-11 cursor-pointer items-center justify-center gap-2 rounded-full text-sm font-medium text-foreground transition-colors",
                  "peer-checked:bg-background peer-checked:font-semibold peer-checked:text-primary-text peer-checked:shadow-sm",
                  "peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus-ring",
                )}
              >
                <Icon className="size-4" aria-hidden="true" />
                {label}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
