import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { chooseLedger, PARISH_CASH, signIn } from "./helpers";

/**
 * Spec §13 accessibility pass: axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on
 * every main screen in light and dark themes. Serious and critical findings
 * fail the test; the rest are printed for review.
 */
const PAGES = [
  "/dashboard",
  "/dashboard?range=custom&from=2026-11-01&to=2026-11-30",
  "/transactions",
  "/transactions?type=expense&status=posted",
  "/transactions/new?type=expense",
  "/transfers/new",
  "/accounts",
  "/categories",
  "/reports?kind=monthly&range=custom&from=2026-11-01&to=2026-11-30",
  "/reports?kind=category&range=custom&from=2026-11-01&to=2026-11-30",
  `/reports?kind=account&range=custom&from=2026-11-01&to=2026-11-30&accountId=${PARISH_CASH}`,
  "/reports?kind=annual&year=2026",
  "/settings",
];

async function scan(page: import("@playwright/test").Page, label: string) {
  // No entrance animations mid-scan: axe would measure contrast on half-faded text.
  await page.emulateMedia({ reducedMotion: "reduce" });
  const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
  const blocking = result.violations.filter((v) => v.impact === "serious" || v.impact === "critical");
  for (const v of result.violations) {
    console.log(`[${label}] ${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) ${v.nodes.slice(0, 2).map((n) => n.target.join(" ")).join(" | ")}`);
  }
  expect(blocking.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).slice(0, 3).join(", ")}`), label).toEqual([]);
}

test("sign-in page", async ({ page }) => {
  await page.goto("/login");
  await scan(page, "login light");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.reload();
  await scan(page, "login dark");
});

for (const scheme of ["light", "dark"] as const) {
  test(`main screens (${scheme})`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme });
    await signIn(page);
    await chooseLedger(page, "Parish");
    for (const path of PAGES) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await scan(page, `${path} ${scheme}`);
    }
  });
}

test("dialogs return focus to the button that opened them", async ({ page }) => {
  await signIn(page);
  await chooseLedger(page, "Parish");
  await page.goto("/accounts");
  const add = page.getByRole("button", { name: "Add account" });
  await add.click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(add).toBeFocused();
});
