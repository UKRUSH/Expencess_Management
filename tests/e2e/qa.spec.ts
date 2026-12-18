import { expect, test } from "@playwright/test";
import { chooseLedger, PARISH_CASH, signIn, sql, sqlOne } from "./helpers";

/**
 * Whole-site QA: every main screen loads with no console errors, uncaught
 * page errors or failed requests; every internal link on those screens
 * resolves; the password-change flow ends at sign-in with its notice.
 */
const SCREENS = [
  "/dashboard", "/dashboard?range=last-month", "/dashboard?range=this-year",
  "/transactions", "/transactions?type=transfer", "/transactions/new?type=income", "/transactions/new?type=expense",
  "/transfers/new", "/accounts", "/accounts?asOf=2026-11-30", "/categories", "/categories?kind=income",
  "/reports", "/reports?kind=category", `/reports?kind=account&accountId=${PARISH_CASH}`, "/reports?kind=annual",
  "/settings", "/more",
];

test("every screen loads cleanly in both ledgers (no console errors, page errors or failed requests)", async ({ page }) => {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error") problems.push(`console on ${page.url()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`page error on ${page.url()}: ${e.message}`));
  page.on("response", (r) => {
    if (r.status() >= 500) problems.push(`${r.status()} ${r.url()}`);
  });
  await signIn(page);
  for (const ledger of ["Parish", "Personal"] as const) {
    await page.goto("/dashboard"); // shows the ledger name, so the switch can be confirmed
    await chooseLedger(page, ledger);
    for (const path of SCREENS) {
      await page.goto(path);
      await page.waitForLoadState("networkidle");
      await expect(page.locator("main")).toBeVisible();
      await expect(page.getByText("Something went wrong")).toHaveCount(0);
    }
  }
  expect(problems).toEqual([]);
});

test("every internal link on the main screens resolves (no 404 or 500)", async ({ page }) => {
  await signIn(page);
  await chooseLedger(page, "Parish");
  const links = new Set<string>();
  for (const path of SCREENS) {
    await page.goto(path);
    for (const href of await page.locator("a[href^='/']").evaluateAll((as) => as.map((a) => a.getAttribute("href") ?? ""))) {
      if (!href.startsWith("/api/") && !href.startsWith("/login")) links.add(href.split("#")[0]!);
    }
  }
  expect(links.size).toBeGreaterThan(30);
  const broken: string[] = [];
  for (const href of links) {
    const response = await page.request.get(href, { maxRedirects: 0 });
    if (response.status() >= 400) broken.push(`${response.status()} ${href}`);
  }
  expect(broken).toEqual([]);
});

test("changing the password signs out everywhere and lands on sign-in with a notice", async ({ page, browser }) => {
  const email = "pwchange@example.test";
  const { r } = await sqlOne<{ r: { user_id: string } }>("select private.invite_user($1, 'Pw Change') as r", [email]);
  await sql("select private.set_password($1, 'the first passphrase')", [r.user_id]);

  // A second device, signed in at the same time.
  const other = await browser.newPage();
  await signIn(other, email, "the first passphrase");

  await signIn(page, email, "the first passphrase");
  await page.goto("/settings");
  await page.locator("#current_password:visible").fill("the first passphrase");
  await page.locator("#new_password:visible").fill("the second passphrase");
  await page.locator("#confirm_password:visible").or(page.locator("#confirm:visible")).first().fill("the second passphrase");
  await page.getByRole("button", { name: "Change password" }).click();
  await page.waitForURL(/\/login\?notice=password-changed/);
  await expect(page.getByText("Your password was changed.")).toBeVisible();

  // The other device is signed out too.
  await other.goto("/dashboard");
  await other.waitForURL(/\/login/);
  await other.close();

  await signIn(page, email, "the second passphrase");
});
