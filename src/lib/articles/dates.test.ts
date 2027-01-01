import { describe, expect, it } from "vitest";
import { dayOf, isPublicationDay, schoolNow } from "./dates";

describe("schoolNow", () => {
  it("gives the day in California, even when it's already tomorrow in UTC", () => {
    expect(schoolNow(new Date("2026-12-31T02:00:00.123Z")).toISOString()).toBe("2026-12-30T18:00:00.123Z"); // winter, UTC-8
    expect(schoolNow(new Date("2026-07-02T06:59:59.000Z")).toISOString()).toBe("2026-07-01T23:59:59.000Z"); // summer, UTC-7
    expect(schoolNow(new Date("2026-07-02T07:00:00.000Z")).toISOString()).toBe("2026-07-02T00:00:00.000Z");
  });
});

describe("isPublicationDay", () => {
  it("accepts real days only", () => {
    expect(isPublicationDay("2024-02-29")).toBe(true);
    for (const bad of ["2026-02-29", "2026-02-31", "2026-13-01", "12/30/2026", "2026-1-5", "2026-12-30T10:00", "", "nope"]) {
      expect(isPublicationDay(bad), bad).toBe(false);
    }
  });
  it("refuses years that are surely typos", () => {
    const year = new Date().getUTCFullYear();
    expect(isPublicationDay("1900-01-01")).toBe(true);
    expect(isPublicationDay("1899-12-31")).toBe(false);
    expect(isPublicationDay("0026-12-30")).toBe(false);
    expect(isPublicationDay(`${year + 1}-12-31`)).toBe(true);
    expect(isPublicationDay(`${year + 2}-01-01`)).toBe(false);
  });
});

it("dayOf reads the day in UTC", () => {
  expect(dayOf(new Date("2026-12-30T23:59:59.999Z"))).toBe("2026-12-30");
  expect(dayOf(null)).toBeNull();
});
