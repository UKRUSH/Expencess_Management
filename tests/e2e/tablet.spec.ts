import { test } from "@playwright/test";
import { chooseLedger, expectNoHorizontalOverflow, signIn } from "./helpers";

/** Spec §16: phone 320px (mobile.spec), tablet and desktop: no ordinary horizontal overflow. */
// Tablet in Chrome (the iPad preset would need WebKit): touch, mobile layout, tablet sizes.
test.use({ viewport: { width: 768, height: 1024 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });

test("tablet portrait and landscape: no horizontal scrolling on the main screens", async ({ page }) => {
  await signIn(page);
  await chooseLedger(page, "Parish");
  for (const viewport of [{ width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
    await page.setViewportSize(viewport);
    for (const path of ["/dashboard", "/transactions", "/accounts", "/reports?kind=category&range=custom&from=2026-11-01&to=2026-11-30",
      "/reports?kind=account&range=custom&from=2026-11-01&to=2026-11-30", "/transactions/new?type=income"]) {
      await page.goto(path);
      await expectNoHorizontalOverflow(page);
    }
  }
});
