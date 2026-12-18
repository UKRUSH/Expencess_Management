import { expect, test } from "@playwright/test";
import { OWNER_EMAIL, signIn, sql, sqlOne } from "./helpers";

/** Spec §7, §16: invited login, wrong password, revoked/expired session, recovery, sign-out. */
test.describe.configure({ mode: "serial" });

const NEW_EMAIL = "invited@example.test";

test("an invited person sets a password once, then signs in", async ({ page }) => {
  const { r } = await sqlOne<{ r: { invite_token: string } }>("select private.invite_user($1, $2) as r", [NEW_EMAIL, "Fr. Invited"]);
  await page.goto(`/accept-invite?token=${r.invite_token}`);
  await expect(page.getByText(NEW_EMAIL)).toBeVisible();
  await page.locator("#password:visible").fill("a long invited passphrase");
  await page.locator("#confirm:visible").fill("a long invited passphrase");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL(/\/login\?notice=password-set/);
  await expect(page.getByText("Your password is set")).toBeVisible();

  await signIn(page, NEW_EMAIL, "a long invited passphrase");
  await expect(page.getByRole("heading", { name: /Good (morning|afternoon|evening), Fr\. Invited/ })).toBeVisible();

  // The link works once.
  await page.context().clearCookies();
  await page.goto(`/accept-invite?token=${r.invite_token}`);
  await expect(page.locator("#password:visible")).toHaveCount(0);
});

test("a wrong password is refused without saying which part was wrong", async ({ page }) => {
  await page.goto("/login");
  await page.locator("#email:visible").fill(OWNER_EMAIL);
  await page.locator("#password:visible").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
});

test("a revoked or expired session can't see anything and goes back to sign-in", async ({ page }) => {
  await signIn(page, NEW_EMAIL, "a long invited passphrase");
  // "Sign out everywhere" / a password change elsewhere bumps the session version.
  await sql("update public.app_users set session_version = session_version + 1 where email = $1", [NEW_EMAIL]);
  await page.goto("/transactions");
  await page.waitForURL(/\/login/);
  const api = await page.request.get("/api/v1/ledgers");
  expect(api.status()).toBe(401);
  expect(api.headers()["cache-control"]).toContain("no-store");
});

test("recovery: a reset link sets a new password and the old one stops working", async ({ page }) => {
  const { t } = await sqlOne<{ t: string }>(
    "select private.issue_token(id, 'reset', interval '1 hour') as t from public.app_users where email = $1", [NEW_EMAIL]);
  await page.goto(`/reset-password?token=${t}`);
  await page.locator("#password:visible").fill("a brand new passphrase");
  await page.locator("#confirm:visible").fill("a brand new passphrase");
  await page.getByRole("button", { name: "Save password" }).click();
  await page.waitForURL(/\/login\?notice=password-reset/);

  await page.locator("#email:visible").fill(NEW_EMAIL);
  await page.locator("#password:visible").fill("a long invited passphrase");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByText("The email or password is not correct.")).toBeVisible();
  await signIn(page, NEW_EMAIL, "a brand new passphrase");
});

test("signing out reloads the page: Back can't show private pages from memory", async ({ page }) => {
  await signIn(page);
  await page.goto(`/transactions`);
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
  await page.getByRole("button", { name: /^Account menu for/ }).click();
  await page.getByRole("button", { name: "Sign out" }).first().click();
  await page.waitForURL(/\/login\?notice=signed-out/);
  await expect(page.getByText("You have signed out.")).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/login/);
  await expect(page.getByRole("heading", { name: "History" })).toHaveCount(0);
});
