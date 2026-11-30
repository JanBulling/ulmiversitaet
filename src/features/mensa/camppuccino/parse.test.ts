import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { camppuccinoStatusSchema, type CamppuccinoStatus } from "./fetch";
import { menuItems, openingWindows, parsePrice } from "./parse";

/** Real response of 30 Nov 2026 (images removed): `staffed`, two shifts, 18 items */
const fixture = camppuccinoStatusSchema.parse(
  JSON.parse(
    fs.readFileSync(
      path.join(import.meta.dirname, "__fixtures__/2026-11-30.json"),
      "utf8",
    ),
  ),
);

const status = (
  overrides: Partial<CamppuccinoStatus> & {
    openMode?: CamppuccinoStatus["venue"]["openMode"];
  },
): CamppuccinoStatus => ({
  ...fixture,
  ...overrides,
  venue: { openMode: overrides.openMode ?? fixture.venue.openMode },
});

const iso = (windows: { startsAt: Date; endsAt: Date }[]) =>
  windows.map((w) => [w.startsAt.toISOString(), w.endsAt.toISOString()]);

describe("Camppuccino prices", () => {
  it("parses the published formats", () => {
    expect(parsePrice("1.00 €")).toEqual({ cents: 100, range: false });
    expect(parsePrice("1.00€")).toEqual({ cents: 100, range: false });
    expect(parsePrice("1,5 €")).toEqual({ cents: 150, range: false });
    expect(parsePrice("2 €")).toEqual({ cents: 200, range: false });
    expect(parsePrice("0.30 € - 0.50 €")).toEqual({ cents: 30, range: true });
    expect(parsePrice("gratis")).toBeNull();
  });
});

describe("Camppuccino menu", () => {
  it("reads the coffees and teas in order, without cup deposit and to-go cups", () => {
    const items = menuItems(fixture);
    expect(items).toHaveLength(16);
    expect(items[0]).toEqual({
      section: "Kaffee",
      name: "Espresso",
      priceCents: 100,
      priceNote: null,
    });
    expect(items[3]).toMatchObject({
      name: "Camppuccino",
      priceCents: 150,
    });
    expect(items.at(-1)).toMatchObject({
      section: "Tee",
      name: "Sencha schlaflos",
      priceCents: 100,
    });
    expect(new Set(items.map((item) => item.section))).toEqual(
      new Set(["Kaffee", "Tee"]),
    );
  });

  it("skips disabled sections and keeps unparseable prices as text", () => {
    const items = menuItems(
      status({
        sections: [
          { ...fixture.sections[0], enabled: false },
          {
            kind: "menu",
            title: "Specials",
            enabled: true,
            content: { items: [{ name: " Waffel ", price: "auf Anfrage" }] },
          },
          { kind: "text", title: "Info", enabled: true, content: "Hallo" },
        ],
      }),
    );
    expect(items).toEqual([
      {
        section: "Specials",
        name: "Waffel",
        priceCents: null,
        priceNote: "auf Anfrage",
      },
    ]);
  });
});

describe("Camppuccino opening windows", () => {
  it("only uses the staffed shifts in staffed mode", () => {
    expect(iso(openingWindows(fixture, "2026-11-30"))).toEqual([
      ["2026-12-02T11:00:00.000Z", "2026-12-02T13:00:00.000Z"],
      ["2026-12-03T09:00:00.000Z", "2026-12-03T11:00:00.000Z"],
    ]);
  });

  it("uses the weekly hours in regular mode, replaced by exceptions", () => {
    const regular = status({
      openMode: "regular",
      upcomingExceptions: [
        // Thursday closed, Friday special hours
        { date: "2026-12-03", kind: "closed", startTime: null, endTime: null },
        {
          date: "2026-12-04",
          kind: "open",
          startTime: "09:00",
          endTime: "11:00",
        },
      ],
    });
    // Weekly: Wednesday (3) 10–14, Thursday (4) 10–16
    expect(iso(openingWindows(regular, "2026-11-30", 7))).toEqual([
      ["2026-12-02T09:00:00.000Z", "2026-12-02T13:00:00.000Z"],
      ["2026-12-04T08:00:00.000Z", "2026-12-04T10:00:00.000Z"],
    ]);
  });

  it("merges weekly hours and shifts in combined mode", () => {
    const combined = status({
      openMode: "combined",
      upcomingOpenings: [
        // Overlaps Wednesday 10–14 (local) and extends it to 15:00
        {
          startsAt: "2026-12-02T12:00:00.000Z",
          endsAt: "2026-12-02T14:00:00.000Z",
        },
      ],
    });
    expect(iso(openingWindows(combined, "2026-11-30", 4))).toEqual([
      ["2026-12-02T09:00:00.000Z", "2026-12-02T14:00:00.000Z"],
      ["2026-12-03T09:00:00.000Z", "2026-12-03T15:00:00.000Z"],
    ]);
  });

  it("uses the summer offset after the change to daylight saving time", () => {
    const regular = status({
      openMode: "regular",
      openingRules: [{ weekday: 1, startTime: "10:00", endTime: "14:00" }],
    });
    // Monday 23 March is in winter time, Monday 30 March in summer time
    expect(iso(openingWindows(regular, "2026-03-23", 8))).toEqual([
      ["2026-03-23T09:00:00.000Z", "2026-03-23T13:00:00.000Z"],
      ["2026-03-30T08:00:00.000Z", "2026-03-30T12:00:00.000Z"],
    ]);
  });
});
