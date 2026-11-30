import { describe, expect, it } from "vitest";

import { nextOpeningDay, openingState } from "./opening-state";

const windows = [
  { startsAt: "2026-12-02T11:00:00.000Z", endsAt: "2026-12-02T13:00:00.000Z" },
  { startsAt: "2026-12-03T09:00:00.000Z", endsAt: "2026-12-03T11:00:00.000Z" },
];
const at = (iso: string) => openingState(windows, Date.parse(iso));

describe("Camppuccino opening state", () => {
  it("is open inside a window, until its end", () => {
    expect(at("2026-12-02T11:00:00Z")).toEqual({
      open: true,
      until: new Date("2026-12-02T13:00:00Z"),
    });
  });

  it("is closed before, between, and after the windows", () => {
    expect(at("2026-11-30T12:00:00Z")).toEqual({
      open: false,
      next: new Date("2026-12-02T11:00:00Z"),
    });
    // The end of a window is already closed
    expect(at("2026-12-02T13:00:00Z")).toEqual({
      open: false,
      next: new Date("2026-12-03T09:00:00Z"),
    });
    expect(at("2026-12-04T00:00:00Z")).toEqual({ open: false, next: null });
    expect(openingState([], Date.now())).toEqual({ open: false, next: null });
  });

  it("finds the day of the current or next opening", () => {
    expect(nextOpeningDay(windows, Date.parse("2026-11-30T12:00:00Z"))).toBe(
      "2026-12-02",
    );
    // During Wednesday's window, Wednesday is still the day
    expect(nextOpeningDay(windows, Date.parse("2026-12-02T12:00:00Z"))).toBe(
      "2026-12-02",
    );
    expect(nextOpeningDay(windows, Date.parse("2026-12-04T00:00:00Z"))).toBe(
      null,
    );
  });
});
