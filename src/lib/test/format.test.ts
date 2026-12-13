import { describe, expect, it } from "vitest";
import {
  formatDate,
  formatDateTime,
  formatDaysAgo,
  formatMoney,
  formatPrintTime,
  movementKind,
  plural,
} from "@/lib/format";

describe("formatDate", () => {
  it("uses day month year, Australian order", () => {
    expect(formatDate(new Date(2026, 11, 3))).toBe("3 Dec 2026");
  });

  it("accepts ISO strings from the API", () => {
    expect(formatDate(new Date(2026, 0, 25).toISOString())).toBe("25 Jan 2026");
  });
});

describe("formatDateTime", () => {
  it("includes the day of the month and a 12-hour time", () => {
    const text = formatDateTime(new Date(2026, 11, 13, 16, 5));
    expect(text).toContain("13 Dec 2026");
    expect(text).toMatch(/4:05\s?pm/i);
  });
});

describe("formatDaysAgo", () => {
  const now = new Date(2026, 11, 13, 9, 0);

  it("says today for earlier the same day", () => {
    expect(formatDaysAgo(new Date(2026, 11, 13, 1, 0), now)).toBe("today");
  });

  it("says yesterday across midnight, not by 24-hour blocks", () => {
    expect(formatDaysAgo(new Date(2026, 11, 12, 23, 0), now)).toBe("yesterday");
  });

  it("counts days within a month", () => {
    expect(formatDaysAgo(new Date(2026, 11, 8), now)).toBe("5 days ago");
  });

  it("gives the date for older loans", () => {
    expect(formatDaysAgo(new Date(2026, 9, 1), now)).toBe("on 1 Oct 2026");
  });
});

describe("formatMoney", () => {
  it("formats whole dollars with a thousands separator and no cents", () => {
    expect(formatMoney(39000)).toBe("$39,000");
  });

  it("shows cents only when there are some", () => {
    expect(formatMoney(12.5)).toBe("$12.50");
  });
});

describe("plural", () => {
  it("handles one and many", () => {
    expect(plural(1, "item")).toBe("1 item");
    expect(plural(3, "item")).toBe("3 items");
    expect(plural(2, "person", "people")).toBe("2 people");
  });
});

describe("movementKind", () => {
  it("is borrowed for a loan record", () => {
    expect(movementKind({ loaned: true, item: { consumable: null } })).toBe(
      "borrowed",
    );
  });

  it("is returned for an asset record that is not a loan", () => {
    expect(movementKind({ loaned: false, item: { consumable: null } })).toBe(
      "returned",
    );
  });

  it("is taken for a consumable", () => {
    expect(
      movementKind({ loaned: false, item: { consumable: { id: "c" } } }),
    ).toBe("taken");
  });
});

describe("formatPrintTime", () => {
  it("shows hours and minutes", () => {
    expect(formatPrintTime(5460)).toBe("1 h 31 min");
    expect(formatPrintTime(7200)).toBe("2 h");
  });

  it("shows minutes, and never zero", () => {
    expect(formatPrintTime(42 * 60)).toBe("42 min");
    expect(formatPrintTime(5)).toBe("1 min");
  });
});
