import { devices, expect, test } from "@playwright/test";
import { chooseLedger, expectNoHorizontalOverflow, signIn } from "./helpers";

/** Spec §8, §13: phone viewport, bottom navigation, 44px targets, no sideways scrolling, theme. */
test.use({ ...devices["Pixel 7"], channel: "chrome" });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await chooseLedger(page, "Parish");
});

test("bottom navigation, quick add and no horizontal scrolling on every main screen", async ({ page }) => {
  const nav = page.getByRole("navigation", { name: /main|primary|bottom/i }).last();
  for (const label of ["Home", "History", "Reports", "More"]) {
    await expect(nav.getByRole("link", { name: label })).toBeVisible();
  }
  for (const path of ["/dashboard", "/transactions", "/transactions/new?type=expense", "/transfers/new", "/accounts", "/categories",
    "/reports", "/reports?kind=account&range=custom&from=2026-11-01&to=2026-11-30", "/settings", "/more"]) {
    await page.goto(path);
    await expectNoHorizontalOverflow(page);
  }
});

test("touch targets on the entry form are at least 44px tall", async ({ page }) => {
  await page.goto("/transactions/new?type=expense");
  for (const locator of [page.locator("#amount:visible"), page.locator("#accountId:visible"), page.locator("#categoryId:visible"), page.getByRole("button", { name: "Save expense" })]) {
    const box = await locator.boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  }
});

test("dark theme applies at once and is remembered on this device", async ({ page }) => {
  await page.goto("/settings");
  await page.getByText("Dark", { exact: true }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await page.getByText("Light", { exact: true }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
});
