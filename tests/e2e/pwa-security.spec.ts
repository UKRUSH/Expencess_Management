import { expect, test } from "@playwright/test";
import { chooseLedger, signIn, sql, sqlOne } from "./helpers";

/** Spec §8 (PWA, offline) and §14 (headers, caching, rate limits). */

test("the manifest makes the app installable, with any + maskable icons", async ({ request }) => {
  const response = await request.get("/manifest.webmanifest");
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect(manifest).toMatchObject({ name: "Clergy Ledger", display: "standalone", start_url: "/dashboard", scope: "/" });
  const purposes = manifest.icons.map((i: { sizes: string; purpose: string }) => `${i.sizes}:${i.purpose}`);
  expect(purposes).toEqual(expect.arrayContaining(["192x192:any", "512x512:any", "512x512:maskable"]));
  for (const icon of manifest.icons) {
    const file = await request.get(icon.src);
    expect(file.ok(), icon.src).toBe(true);
    expect(file.headers()["content-type"]).toContain("image/png");
  }
  expect((await request.get("/apple-icon.png")).ok()).toBe(true);
});

test("the service worker is fresh, same-origin only, and caches only a public allowlist", async ({ request }) => {
  const response = await request.get("/sw.js");
  expect(response.ok()).toBe(true);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const source = await response.text();
  expect(source).toContain('"/offline.html"');
  expect(source).not.toMatch(/\/api\/|\/dashboard"|\/transactions"/);
  expect((await request.get("/offline.html")).ok()).toBe(true);
});

test("security headers on every page; private pages and APIs are never cached", async ({ page, request }) => {
  const login = await request.get("/login");
  const headers = login.headers();
  expect(headers["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(headers["content-security-policy"]).toContain("object-src 'none'");
  expect(headers["content-security-policy"]).toContain("base-uri 'self'");
  expect(headers["x-frame-options"]).toBe("DENY");
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  expect(headers["x-powered-by"]).toBeUndefined();

  await signIn(page);
  for (const path of ["/dashboard", "/transactions", "/reports"]) {
    const response = await page.request.get(path);
    expect(response.status(), path).toBe(200);
    expect(response.headers()["cache-control"], path).toMatch(/no-store|private/);
    expect(response.headers()["cache-control"], path).not.toMatch(/public|s-maxage/);
  }
  const api = await page.request.get("/api/v1/ledgers");
  expect(api.headers()["cache-control"]).toBe("private, no-store");
});

test("offline: a banner appears, a save waits (no false success) and completes once back online", async ({ page, context }) => {
  await signIn(page);
  await chooseLedger(page, "Parish");
  await page.goto("/transactions/new?type=income");
  await page.locator("#amount:visible").fill("321");
  await page.getByText("More details (optional)").click();
  await page.locator("#title:visible").fill("E2E offline offering");

  await context.setOffline(true);
  await expect(page.getByRole("status").filter({ hasText: "You're offline" })).toBeVisible();
  await page.getByRole("button", { name: "Save income" }).click();
  await expect(page.getByRole("button", { name: "Saving…" }).first()).toBeVisible();
  await page.waitForTimeout(1500);
  expect(page.url()).toContain("/transactions/new");
  expect(await sql("select 1 from public.transactions where title = 'E2E offline offering'")).toHaveLength(0);

  await context.setOffline(false);
  await page.waitForURL(/\/transactions\/[0-9a-f-]{36}\?notice=saved/, { timeout: 30_000 });
  expect(await sql("select 1 from public.transactions where title = 'E2E offline offering'")).toHaveLength(1);
});

test("opening the app with no connection shows the offline page (served by the service worker)", async ({ page, context }) => {
  await page.goto("/login");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload(); // now controlled by the worker
  await context.setOffline(true);
  await page.goto("/dashboard").catch(() => undefined);
  await expect(page.getByRole("heading", { name: "You're offline" })).toBeVisible();
  await context.setOffline(false);
});

test("expensive endpoints are rate limited per user (429 with Retry-After)", async ({ page }) => {
  // A separate user, so other tests' limits are unaffected.
  const email = "rate@example.test";
  const { r } = await sqlOne<{ r: { user_id: string } }>("select private.invite_user($1, 'Rate') as r", [email]);
  await sql("select private.set_password($1, 'rate limit passphrase')", [r.user_id]);
  const { id } = await sqlOne<{ id: string }>("select private.create_ledger('Rate', 'personal') as id");
  await sql("select private.grant_ledger_role($1, $2, 'owner')", [id, r.user_id]);
  await signIn(page, email, "rate limit passphrase");

  const statuses: number[] = [];
  let retryAfter: string | undefined;
  for (let i = 0; i < 31; i++) {
    const response = await page.request.get(`/api/v1/reports?ledgerId=${id}&kind=monthly&range=last-month`);
    statuses.push(response.status());
    if (response.status() === 429) retryAfter = response.headers()["retry-after"];
  }
  expect(statuses.slice(0, 30).every((s) => s === 200)).toBe(true);
  expect(statuses[30]).toBe(429);
  expect(Number(retryAfter)).toBeGreaterThan(0);
});
