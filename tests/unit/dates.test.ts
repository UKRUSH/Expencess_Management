import { describe, expect, it } from "vitest";
import {
  addDays,
  compareLocalDates,
  dayBefore,
  daysInMonth,
  endOfMonth,
  formatLocalDate,
  isLeapYear,
  isValidLocalDate,
  rangeForPreset,
  startOfMonth,
  todayLocalDate,
} from "@/lib/dates";

describe("isValidLocalDate", () => {
  it.each(["2026-12-15", "2024-02-29", "2000-02-29", "2026-01-31", "1900-01-01"])(
    "accepts %s",
    (value) => expect(isValidLocalDate(value)).toBe(true),
  );

  it.each([
    "2026-02-29",
    "1900-02-29",
    "2026-13-01",
    "2026-00-10",
    "2026-04-31",
    "2026-12-1",
    "26-12-15",
    "2026/12/15",
    "2026-12-15T00:00:00Z",
    "",
    "1899-12-31",
  ])("rejects %j", (value) => expect(isValidLocalDate(value)).toBe(false));

  it("rejects non-strings", () => {
    expect(isValidLocalDate(20261215)).toBe(false);
    expect(isValidLocalDate(null)).toBe(false);
  });
});

describe("calendar helpers", () => {
  it("knows leap years", () => {
    expect(isLeapYear(2024)).toBe(true);
    expect(isLeapYear(2026)).toBe(false);
    expect(isLeapYear(1900)).toBe(false);
    expect(isLeapYear(2000)).toBe(true);
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2026, 2)).toBe(28);
    expect(daysInMonth(2026, 12)).toBe(31);
  });

  it("adds days across month, year and leap boundaries", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2024-02-28", 1)).toBe("2024-02-29");
    expect(addDays("2024-03-01", -1)).toBe("2024-02-29");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    expect(dayBefore("2027-01-01")).toBe("2026-12-31");
  });

  it("finds month bounds", () => {
    expect(startOfMonth("2026-12-15")).toBe("2026-12-01");
    expect(endOfMonth("2026-12-15")).toBe("2026-12-31");
    expect(endOfMonth("2024-02-10")).toBe("2024-02-29");
  });

  it("compares dates", () => {
    expect(compareLocalDates("2026-01-01", "2026-01-02")).toBe(-1);
    expect(compareLocalDates("2026-01-02", "2026-01-02")).toBe(0);
    expect(compareLocalDates("2027-01-01", "2026-12-31")).toBe(1);
  });

  it("formats deterministically", () => {
    expect(formatLocalDate("2026-12-15")).toBe("15 Dec 2026");
    expect(formatLocalDate("2024-02-01")).toBe("1 Feb 2024");
  });
});

describe("todayLocalDate (Asia/Colombo, UTC+05:30)", () => {
  it("rolls over to the next day at 18:30 UTC", () => {
    expect(todayLocalDate("Asia/Colombo", new Date("2026-12-15T18:29:59Z"))).toBe("2026-12-15");
    expect(todayLocalDate("Asia/Colombo", new Date("2026-12-15T18:30:00Z"))).toBe("2026-12-16");
  });

  it("is independent of the UTC date", () => {
    expect(todayLocalDate("Asia/Colombo", new Date("2026-12-31T19:00:00Z"))).toBe("2027-01-01");
    expect(todayLocalDate("UTC", new Date("2026-12-31T19:00:00Z"))).toBe("2026-12-31");
  });
});

describe("rangeForPreset", () => {
  it("resolves this month, last month and this year", () => {
    expect(rangeForPreset("this-month", "2026-12-15")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeForPreset("last-month", "2026-12-15")).toEqual({ from: "2026-11-01", to: "2026-11-30" });
    expect(rangeForPreset("this-year", "2026-12-15")).toEqual({ from: "2026-01-01", to: "2026-12-31" });
  });

  it("handles January and leap February for last month", () => {
    expect(rangeForPreset("last-month", "2027-01-10")).toEqual({ from: "2026-12-01", to: "2026-12-31" });
    expect(rangeForPreset("last-month", "2024-03-31")).toEqual({ from: "2024-02-01", to: "2024-02-29" });
  });
});
