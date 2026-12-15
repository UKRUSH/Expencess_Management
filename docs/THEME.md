# Theme notes: contrast measurements and documented additions

The supplied theme (specification Appendix A) is kept **verbatim** as Section 1 of
`src/app/globals.css`. Spec §13 asks to verify contrast rather than assume it, and to
document any derived shades without silently replacing the source theme. This file
records what was measured and what was added in Section 2 of `globals.css`.

`tests/unit/theme-contrast.test.ts` re-computes every ratio below from the real CSS
on each test run, so a future colour change that breaks AA fails the build.

## 1. Measured problems in the supplied theme

WCAG 2.x contrast ratios, computed from the OKLCH values (sRGB gamut, relative luminance).

| Pair | Theme | Ratio | AA needs | Result |
|---|---|---|---|---|
| white text on `--primary` | light | 2.94:1 | 4.5:1 | fails |
| `--primary` text on `--background` | light | 2.94:1 | 4.5:1 | fails |
| `--accent-foreground` on `--accent` | light | 2.46:1 | 4.5:1 | fails |
| white text on `--destructive` | both | 4.11:1 | 4.5:1 | fails |
| white text on `--primary` | dark | 2.97:1 | 4.5:1 | fails |
| `--muted-foreground` on `--card` | dark | 3.88:1 | 4.5:1 | fails |
| `--ring` focus outline on `--background` | light | ≈2.9:1 | 3:1 (non-text) | fails |

Everything else checked passes, for example light `--foreground` on `--card` at 17.4:1 and
dark `--card-foreground` on `--card` at 12.6:1.

## 2. Additive tokens (source values unchanged)

These new tokens keep the theme's hues and are used by components where the source token
fails. Tailwind utilities: `bg-primary-solid`, `text-primary-text`, `text-income`, and so on.

| Token | Light | Dark | Used for | Worst measured ratio |
|---|---|---|---|---|
| `--primary-solid` (+ white foreground) | `oklch(0.54 0.16 245)` | `oklch(0.52 0.16 245)` | filled primary buttons, brand mark | 4.92:1 / 5.33:1 |
| `--primary-text` | `oklch(0.5 0.16 245)` | `oklch(0.6692 0.1607 245.011)` (= source dark primary) | links, active nav, accent text | 4.85:1 on light accent |
| `--destructive-solid` (+ white foreground) | `oklch(0.54 0.2 25.77)` | same | filled destructive buttons | 5.61:1 |
| `--destructive-text` | `oklch(0.54 0.2 25.77)` | `oklch(0.7 0.18 22)` | error text and icons | ≥5.2:1 |
| `--income` | `oklch(0.48 0.13 152)` | `oklch(0.75 0.16 155)` | income amounts (always with `+` sign and label) | ≥4.5:1 on background, card, muted |
| `--expense` | `oklch(0.53 0.2 25.77)` | `oklch(0.7 0.18 22)` | expense amounts (always with `-` sign and label) | ≥4.5:1 on background, card, muted |
| `--focus-ring` | `oklch(0.5 0.16 245)` | `oklch(0.6818 0.1584 243.354)` (= source ring) | 2px `:focus-visible` outline | 5.79:1 light |

The source `--primary`, `--ring` and `--chart-*` tokens are still used where contrast is not
needed for legibility: chart fills (always paired with numeric tables), decorative accents,
and the Appendix A `outline-ring/50` base rule.

## 3. One documented override

| Token | Theme | Source value | New value | Reason |
|---|---|---|---|---|
| `--muted-foreground` | dark | `oklch(0.5637 0.0078 247.9662)` | `oklch(0.66 0.0078 247.9662)` | Source gives 3.88:1 on cards. Same hue and chroma at L=0.66 gives 5.71:1 on card and 6.76:1 on background. Secondary text appears on cards throughout the app, so a separate token would be error-prone. |

The source value is still present, unedited, in Section 1. The override is in Section 2.

## 4. Integration glue (no visual change)

- **Open Sans:** `next/font/google` self-hosts Open Sans under a generated family name,
  exposed as `--font-open-sans`. Section 2 sets
  `--font-sans: var(--font-open-sans), Open Sans, sans-serif`, so the supplied stack stays as
  the fallback.
- **Self-referencing `@theme inline` mappings** (`--font-sans: var(--font-sans)`, shadow tokens):
  the Tailwind 4.3 compiler emits these inside `@layer theme`, where the unlayered `:root` and
  `.dark` declarations override them. They resolve correctly, so the Appendix A mapping was
  **not** changed. This was verified in the compiled CSS during Part 1.
- **Dark mode** uses the supplied `.dark` class strategy (`@custom-variant dark (&:is(.dark *))`).
  An inline `<head>` script applies the class before first paint.
- **`sidebar-collapsed` variant:** `&:where([data-sidebar="collapsed"] *)`, set on `<html>` before paint.

## 5. Re-checking

```bash
npm test -- theme-contrast
```

To evaluate a new colour, add its pair to `TEXT_PAIRS` in the test, then run the command above.
