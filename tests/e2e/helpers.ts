import { expect, type Page } from "@playwright/test";
import pg from "pg";

export const OWNER_EMAIL = "owner@example.test";
export const OWNER_PASSWORD = "e2e-owner-password-1";
export const PARISH = "10000000-0000-4000-8000-000000000002";
export const PERSONAL = "10000000-0000-4000-8000-000000000001";
export const PARISH_CASH = "20000000-0000-4000-8000-000000000003";
export const PARISH_BANK = "20000000-0000-4000-8000-000000000004";

/** Direct owner access to the throwaway test database (never the app's connection). */
export async function sql<T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const client = new pg.Client({ connectionString: process.env.E2E_DB_URL });
  await client.connect();
  try {
    return (await client.query<T>(text, params)).rows;
  } finally {
    await client.end();
  }
}

export async function signIn(page: Page, email = OWNER_EMAIL, password = OWNER_PASSWORD) {
  await page.goto("/login");
  await page.locator("#email:visible").fill(email);
  await page.locator("#password:visible").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/dashboard/);
}

/** Choose the active ledger with the top-bar selector and wait for the page to follow. */
export async function chooseLedger(page: Page, name: "Parish" | "Personal") {
  const select = page.locator("select[aria-label=Ledger]").locator("visible=true").first();
  await select.selectOption({ label: name });
  await expect(page.getByText(`${name} ledger`).first()).toBeVisible();
}

/** The page has no horizontal overflow at the current viewport. */
export async function expectNoHorizontalOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
}

/** Exactly one row (throws otherwise). */
export async function sqlOne<T extends pg.QueryResultRow = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T> {
  const rows = await sql<T>(text, params);
  if (rows.length !== 1) throw new Error(`expected one row, got ${rows.length}: ${text}`);
  return rows[0]!;
}
