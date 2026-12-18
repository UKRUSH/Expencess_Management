import { describe, expect, it } from "vitest";
import { axisLabel, axisTicks, bucketLabel, foldTail, greeting, historyHref, localHour, resolvePeriod } from "@/lib/finance/period";

describe("dashboard period (spec §3.2)", () => {
  const today = "2026-12-16";

  it("defaults to this month and resolves the presets", () => {
    expect(resolvePeriod({}, today)).toMatchObject({ key: "this-month", from: "2026-12-01", to: "2026-12-31", label: "This month", fellBack: false });
    expect(resolvePeriod({ range: "last-month" }, today)).toMatchObject({ from: "2026-11-01", to: "2026-11-30" });
    expect(resolvePeriod({ range: "this-year" }, today)).toMatchObject({ from: "2026-01-01", to: "2026-12-31" });
    expect(resolvePeriod({ range: "last-month" }, "2026-01-05")).toMatchObject({ from: "2025-12-01", to: "2025-12-31" });
  });

  it("accepts a valid custom range and labels it", () => {
    expect(resolvePeriod({ range: "custom", from: "2026-11-01", to: "2026-11-30" }, today)).toEqual({
      key: "custom", from: "2026-11-01", to: "2026-11-30", label: "1 Nov 2026 – 30 Nov 2026", fellBack: false,
    });
  });

  it("falls back to this month for an invalid custom range", () => {
    for (const bad of [
      { from: "2026-11-30", to: "2026-11-01" },
      { from: "2026-12-17", to: "2026-12-31" },
      { from: "2026-02-30", to: "2026-03-01" },
      { from: "2010-01-01", to: "2026-01-01" },
      { from: undefined, to: "2026-01-01" },
    ]) {
      expect(resolvePeriod({ range: "custom", ...bad }, today)).toMatchObject({ key: "this-month", fellBack: true });
    }
    expect(resolvePeriod({ range: "nonsense" }, today)).toMatchObject({ key: "this-month", fellBack: false });
  });
});

describe("greeting in Asia/Colombo", () => {
  it("uses the Colombo hour, not the server's", () => {
    // 2026-12-16 02:00 UTC = 07:30 in Colombo (UTC+05:30).
    expect(localHour(new Date("2026-12-16T02:00:00Z"))).toBe(7);
    expect(localHour(new Date("2026-12-16T18:29:00Z"))).toBe(23);
    expect(localHour(new Date("2026-12-16T18:31:00Z"))).toBe(0);
  });

  it("picks the part of day and adds the name when there is one", () => {
    expect(greeting(7, "Father Perera")).toBe("Good morning, Father Perera");
    expect(greeting(12, " ")).toBe("Good afternoon");
    expect(greeting(16, null)).toBe("Good afternoon");
    expect(greeting(17, "Fr. Silva")).toBe("Good evening, Fr. Silva");
  });
});

describe("chart helpers", () => {
  it("labels trend buckets by day or month", () => {
    expect(bucketLabel("2026-11-05", "day")).toBe("5 Nov");
    expect(bucketLabel("2026-11-01", "month")).toBe("Nov 2026");
  });

  it("makes clean ticks that cover the maximum", () => {
    expect(axisTicks(8_000_000n)).toEqual([0n, 2_000_000n, 4_000_000n, 6_000_000n, 8_000_000n]);
    expect(axisTicks(250_000n)).toEqual([0n, 100_000n, 200_000n, 300_000n]);
    expect(axisTicks(0n)).toEqual([0n, 100n]);
    const ticks = axisTicks(123_456_789n);
    expect(ticks.at(-1)! >= 123_456_789n).toBe(true);
    expect(ticks.length).toBeLessThanOrEqual(6);
  });

  it("uses one label style per axis: full under 10,000, compact above", () => {
    expect(axisLabel(250_000n, 900_000n)).toBe("2,500");
    expect(axisLabel(2_000_000n, 8_000_000n)).toBe("20K");
    expect(axisLabel(150_000_000n, 200_000_000n)).toBe("1.5M");
    expect(axisLabel(500_000n, 8_000_000n)).toBe("5K");
  });

  it("folds the tail into Other", () => {
    const items = [5n, 4n, 3n, 2n, 1n];
    expect(foldTail(items, 3, (x) => x)).toEqual({ shown: [5n, 4n, 3n], otherMinor: 3n, otherCount: 2 });
    expect(foldTail(items, 9, (x) => x)).toEqual({ shown: items, otherMinor: 0n, otherCount: 0 });
  });

  it("builds filtered history links without empty parameters", () => {
    expect(historyHref({ type: "income", from: "2026-11-01", to: undefined })).toBe("/transactions?type=income&from=2026-11-01");
    expect(historyHref({})).toBe("/transactions");
  });
});

import { previousPeriod, yearRange } from "@/lib/finance/period";

describe("previous period for comparisons (report boundaries)", () => {
  it("whole months compare with whole months, across year ends and leap days", () => {
    expect(previousPeriod("2026-11-01", "2026-11-30")).toEqual({ from: "2026-10-01", to: "2026-10-31" });
    expect(previousPeriod("2026-01-01", "2026-01-31")).toEqual({ from: "2025-12-01", to: "2025-12-31" });
    expect(previousPeriod("2024-03-01", "2024-03-31")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
    expect(previousPeriod("2025-03-01", "2025-03-31")).toEqual({ from: "2025-02-01", to: "2025-02-28" });
    expect(previousPeriod("2024-02-01", "2024-02-29")).toEqual({ from: "2024-01-01", to: "2024-01-31" });
    expect(previousPeriod("2026-10-01", "2026-12-31")).toEqual({ from: "2026-07-01", to: "2026-09-30" });
  });

  it("a year compares with the previous year", () => {
    expect(previousPeriod(yearRange(2025).from, yearRange(2025).to)).toEqual({ from: "2024-01-01", to: "2024-12-31" });
  });

  it("other ranges compare with the same number of days just before", () => {
    expect(previousPeriod("2026-11-10", "2026-11-19")).toEqual({ from: "2026-10-31", to: "2026-11-09" });
    expect(previousPeriod("2024-03-01", "2024-03-01")).toEqual({ from: "2024-02-29", to: "2024-02-29" });
    expect(previousPeriod("2026-11-01", "2026-11-15")).toEqual({ from: "2026-10-17", to: "2026-10-31" });
  });
});

import { comparisonPeriod, percentChange } from "@/lib/finance/period";

describe("dashboard comparison period (same stretch of the previous period)", () => {
  const today = "2026-12-18";
  it("compares a month in progress with the same days of last month", () => {
    expect(comparisonPeriod(resolvePeriod({}, today), today)).toEqual({ from: "2026-11-01", to: "2026-11-18", label: "1–18 Nov" });
  });
  it("clamps to the end of a shorter month, including leap years", () => {
    expect(comparisonPeriod(resolvePeriod({}, "2024-03-31"), "2024-03-31")).toMatchObject({ from: "2024-02-01", to: "2024-02-29" });
    expect(comparisonPeriod(resolvePeriod({}, "2025-03-30"), "2025-03-30")).toMatchObject({ from: "2025-02-01", to: "2025-02-28" });
  });
  it("this year compares with the same part of last year; last month with the month before", () => {
    expect(comparisonPeriod(resolvePeriod({ range: "this-year" }, today), today)).toMatchObject({ from: "2025-01-01", to: "2025-12-18" });
    expect(comparisonPeriod(resolvePeriod({ range: "last-month" }, today), today)).toMatchObject({ from: "2026-10-01", to: "2026-10-31", label: "1–31 Oct" });
    expect(comparisonPeriod(resolvePeriod({ range: "this-month" }, "2026-01-10"), "2026-01-10")).toMatchObject({ from: "2025-12-01", to: "2025-12-10" });
  });
  it("custom ranges compare with the same number of days just before", () => {
    expect(comparisonPeriod(resolvePeriod({ range: "custom", from: "2026-11-10", to: "2026-11-19" }, today), today))
      .toMatchObject({ from: "2026-10-31", to: "2026-11-09" });
  });
  it("percent change is null without a base, signed otherwise", () => {
    expect(percentChange(150n, 100n)).toBe(50);
    expect(percentChange(50n, 100n)).toBe(-50);
    expect(percentChange(100n, 0n)).toBeNull();
    expect(percentChange(-50n, -100n)).toBe(50);
    expect(percentChange(1n, 3n)).toBe(-67);
  });
});
