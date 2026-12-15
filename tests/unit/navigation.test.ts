import { describe, expect, it } from "vitest";
import { activeNavHref, MOBILE_NAV, MORE_NAV, SIDEBAR_NAV } from "@/lib/config/navigation";

describe("navigation", () => {
  it("has exactly four mobile tabs: Home, History, Reports, More (spec §3.2)", () => {
    expect(MOBILE_NAV.map((item) => item.label)).toEqual(["Home", "History", "Reports", "More"]);
  });

  it("lists Accounts, Categories and Settings under More", () => {
    expect(MORE_NAV.map((item) => item.label)).toEqual(["Accounts", "Categories", "Settings"]);
  });

  it("uses unique hrefs", () => {
    const hrefs = SIDEBAR_NAV.map((item) => item.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
  });

  it.each([
    ["/dashboard", "/dashboard", "/dashboard"],
    ["/transactions", "/transactions", "/transactions"],
    ["/transactions/new", "/transactions", "/transactions"],
    ["/transactions/abc/edit", "/transactions", "/transactions"],
    ["/transfers/new", "/transactions", "/transactions"],
    ["/accounts", "/accounts", "/more"],
    ["/settings", "/settings", "/more"],
    ["/more", null, "/more"],
    ["/reports", "/reports", "/reports"],
    ["/dashboardish", null, null],
    ["/unknown", null, null],
  ])("%s -> sidebar %s, mobile %s", (pathname, sidebar, mobile) => {
    expect(activeNavHref(pathname, "sidebar")).toBe(sidebar);
    expect(activeNavHref(pathname, "mobile")).toBe(mobile);
  });
});
