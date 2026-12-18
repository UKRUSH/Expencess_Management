import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import { chooseLedger, PARISH, signIn, sql, sqlOne } from "./helpers";

/** Spec §4–§6, §16: create/edit/void, transfer, search, reports and export, end to end. */
test.describe.configure({ mode: "serial" });

test.beforeEach(async ({ page }) => {
  await signIn(page);
  await chooseLedger(page, "Parish");
});

test("record an expense, correct it (audited) and void it with a reason", async ({ page }) => {
  await page.goto("/transactions/new?type=expense");
  await expect(page.locator("#amount:visible")).toBeFocused();
  await page.locator("#amount:visible").fill("2,500");
  await page.getByText("More details (optional)").click();
  await page.locator("#title:visible").fill("E2E altar candles");
  await page.getByRole("button", { name: "Save expense" }).click();
  await page.waitForURL(/\/transactions\/[0-9a-f-]{36}\?notice=saved/);
  await expect(page.getByText("-LKR 2,500.00").filter({ visible: true })).toBeVisible();
  await expect(page.getByText(/Recorded\s+by you/)).toBeVisible();

  await page.getByRole("link", { name: "Edit" }).click();
  await page.locator("#amount:visible").fill("2,750");
  await page.getByRole("button", { name: "Save changes" }).click();
  await page.waitForURL(/\?notice=updated/);
  await expect(page.getByText("Amount: LKR 2,500.00 → LKR 2,750.00")).toBeVisible();

  await page.getByRole("button", { name: "Void entry" }).click();
  await page.locator("#void-reason:visible").fill("Recorded in the wrong ledger");
  await page.getByRole("dialog").getByRole("button", { name: "Void entry" }).click();
  await expect(page.getByText(/Voided\s+by you/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Edit" })).toHaveCount(0);

  const rows = await sql<{ status: string; amount_minor: string }>(
    "select status, amount_minor::text from public.transactions where title = 'E2E altar candles'");
  expect(rows).toEqual([{ status: "void", amount_minor: "275000" }]);
});

test("transfer between accounts leaves the ledger total unchanged", async ({ page }) => {
  await page.goto("/accounts");
  const total = await page.locator("[data-ledger-total]").textContent();
  await page.goto("/transfers/new");
  await page.locator("#amount:visible").fill("1,000");
  await page.locator("#fromAccountId:visible").selectOption({ label: "Parish cash fund" });
  await page.locator("#toAccountId:visible").selectOption({ label: "Parish bank account" });
  await page.locator("#notes:visible").fill("E2E deposit");
  await page.getByRole("button", { name: "Save transfer" }).click();
  await page.waitForURL(/\/transfers\/[0-9a-f-]{36}\?notice=saved/);
  await expect(page.getByText("Transfer saved.")).toBeVisible();
  await page.goto("/accounts");
  await expect(page.locator("[data-ledger-total]")).toHaveText(total!);
});

test("search finds a record server-side; filters show as removable chips", async ({ page }) => {
  await page.goto("/transactions");
  await page.locator("#history-q:visible").fill("e2e DEPOSIT");
  await page.waitForURL(/q=e2e\+DEPOSIT|q=e2e%20DEPOSIT/);
  await expect(page.getByText("1 record")).toBeVisible();
  await expect(page.getByText("Parish cash fund → Parish bank account").filter({ visible: true }).first()).toBeVisible();
  await page.getByRole("link", { name: /Remove filter: “e2e DEPOSIT”/ }).click();
  await page.waitForURL((url) => url.search === "");
});

test("the monthly report reconciles the §6 example, and its CSV downloads", async ({ page }) => {
  await page.goto("/reports?kind=monthly&range=custom&from=2026-11-01&to=2026-11-30");
  for (const value of ["LKR 10,000.00", "LKR 80,000.00", "LKR 35,000.00", "LKR 55,000.00"]) {
    await expect(page.getByText(value).first()).toBeVisible();
  }
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download CSV" }).click()]);
  expect(download.suggestedFilename()).toBe("clergy-ledger_parish_monthly_2026-11-01_2026-11-30.csv");
  const csv = readFileSync((await download.path())!);
  expect([...csv.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
  expect(csv.toString("utf8")).toContain("Closing balance (as of 2026-11-30),55000.00");
});

test("History exports exactly its filtered results", async ({ page }) => {
  await page.goto("/transactions?type=expense&status=posted&from=2026-11-01&to=2026-11-30");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: /Download CSV/ }).click()]);
  const text = readFileSync((await download.path())!, "utf8");
  const { n } = await sqlOne<{ n: number }>(
    "select count(*)::int as n from public.transactions where ledger_id = $1 and type = 'expense' and status = 'posted' and transaction_date between '2026-11-01' and '2026-11-30'",
    [PARISH]);
  expect(text).toContain(`Records,${n}`);
  expect(text).toContain("Posted expenses,35000.00");
});
