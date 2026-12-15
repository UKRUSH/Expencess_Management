/**
 * Verifies WCAG AA contrast for the colour pairs the UI actually uses, reading
 * the real tokens from src/app/globals.css (spec §13: verify, don't assume).
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const css = readFileSync(
  fileURLToPath(new URL("../../src/app/globals.css", import.meta.url)),
  "utf8",
);

type Oklch = [number, number, number];

/** Merge every `selector { ... }` block in source order; later declarations win. */
function tokens(selector: ":root" | ".dark"): Map<string, Oklch> {
  const map = new Map<string, Oklch>();
  const escaped = selector.replace(".", "\\.");
  const blockPattern = new RegExp(`(?:^|\\n)${escaped} \\{([^}]*)\\}`, "g");
  for (const block of css.matchAll(blockPattern)) {
    const body = block[1] ?? "";
    for (const decl of body.matchAll(/--([\w-]+):\s*oklch\(([^)]+)\)/g)) {
      const parts = (decl[2] ?? "").trim().split(/\s+/).map(Number);
      map.set(decl[1] ?? "", [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0]);
    }
  }
  return map;
}

function relativeLuminance([L, C, H]: Oklch): number {
  const h = (H * Math.PI) / 180;
  const a = C * Math.cos(h);
  const b = C * Math.sin(h);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(a: Oklch, b: Oklch): number {
  const x = relativeLuminance(a);
  const y = relativeLuminance(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

const TEXT_PAIRS: ReadonlyArray<[string, string]> = [
  ["foreground", "background"],
  ["foreground", "accent"],
  ["foreground", "input"],
  ["card-foreground", "card"],
  ["muted-foreground", "background"],
  ["muted-foreground", "card"],
  ["muted-foreground", "muted"],
  ["secondary-foreground", "secondary"],
  ["sidebar-foreground", "sidebar"],
  ["primary-solid-foreground", "primary-solid"],
  ["destructive-solid-foreground", "destructive-solid"],
  ["primary-text", "background"],
  ["primary-text", "card"],
  ["primary-text", "accent"],
  ["primary-text", "sidebar-accent"],
  ["destructive-text", "background"],
  ["destructive-text", "card"],
  ["income", "background"],
  ["income", "card"],
  ["income", "muted"],
  ["expense", "background"],
  ["expense", "card"],
  ["expense", "muted"],
];

const THEMES = {
  light: tokens(":root"),
  dark: new Map([...tokens(":root"), ...tokens(".dark")]),
};

describe.each(Object.entries(THEMES))("%s theme contrast", (_name, theme) => {
  const get = (token: string): Oklch => {
    const value = theme.get(token);
    if (!value) throw new Error(`Missing token --${token}`);
    return value;
  };

  it.each(TEXT_PAIRS)("--%s on --%s meets 4.5:1", (fg, bg) => {
    expect(contrast(get(fg), get(bg))).toBeGreaterThanOrEqual(4.5);
  });

  it("focus ring meets 3:1 against the background", () => {
    expect(contrast(get("focus-ring"), get("background"))).toBeGreaterThanOrEqual(3);
  });
});

describe("supplied theme is preserved", () => {
  it.each([
    "--primary: oklch(0.6723 0.1606 244.9955);",
    "--primary: oklch(0.6692 0.1607 245.0110);",
    "--muted-foreground: oklch(0.5637 0.0078 247.9662);",
    "--radius: 1.3rem;",
    "--font-sans: Open Sans, sans-serif;",
    "@custom-variant dark (&:is(.dark *));",
  ])("still contains %s", (line) => {
    expect(css).toContain(line);
  });
});
