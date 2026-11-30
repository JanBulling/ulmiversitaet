import { asc, eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  camppuccinoOpenings,
  categoryGroups,
  mealCategories,
  mealHistory,
  meals,
  priceHistory,
} from "@/lib/db/schema";
import { createTestDatabase } from "@/lib/db/testing/test-database";
import type { MenuItem } from "../scraper/merge-translations";
import { syncMenu, type MensaDatabase } from "../sync/sync-menu";
import type { CamppuccinoItem, OpeningWindow } from "./parse";
import { camppuccinoCategory, syncCamppuccino } from "./sync";

let db: MensaDatabase;
let close: () => Promise<void>;

beforeEach(async () => {
  ({ db, close } = await createTestDatabase());
});
afterEach(() => close());

/** Monday 30 Nov 2026, 07:00 in Berlin */
const NOW = new Date("2026-11-30T06:00:00Z");

const espresso: CamppuccinoItem = {
  section: "Kaffee",
  name: "Espresso",
  priceCents: 100,
  priceNote: null,
};
const camppuccino: CamppuccinoItem = {
  section: "Kaffee",
  name: "Camppuccino",
  priceCents: 150,
  priceNote: null,
};
const earlGrey: CamppuccinoItem = {
  section: "Tee",
  name: "Earl Grey Noblese",
  priceCents: 100,
  priceNote: null,
};

/** Shifts on Wednesday 12–14 and Thursday 10–12 (local time) */
const openings: OpeningWindow[] = [
  {
    startsAt: new Date("2026-12-02T11:00:00Z"),
    endsAt: new Date("2026-12-02T13:00:00Z"),
  },
  {
    startsAt: new Date("2026-12-03T09:00:00Z"),
    endsAt: new Date("2026-12-03T11:00:00Z"),
  },
];

const cafeHistory = () =>
  db
    .select({
      date: mealHistory.date,
      name: mealHistory.name,
      position: mealHistory.position,
    })
    .from(mealHistory)
    .orderBy(asc(mealHistory.date), asc(mealHistory.position));

/** Display category of a section's raw category */
async function groupOf(section: string) {
  const [row] = await db
    .select({ group: categoryGroups })
    .from(mealCategories)
    .innerJoin(categoryGroups, eq(categoryGroups.id, mealCategories.groupId))
    .where(eq(mealCategories.name, camppuccinoCategory(section)));
  return row?.group;
}

function mensaItem(overrides: Partial<MenuItem> = {}): MenuItem {
  return {
    position: 0,
    category: "VEGAN",
    name: "Tikka Masala",
    nameEn: null,
    soldOut: false,
    allergens: [],
    types: ["van"],
    prices: {
      studentCents: 465,
      employeeCents: 675,
      guestCents: 885,
      note: null,
    },
    nutrition: {
      energyKj: null,
      energyKcal: null,
      proteinG: null,
      fatG: null,
      saturatedFatG: null,
      carbohydratesG: null,
      sugarG: null,
      saltG: null,
      co2G: null,
    },
    ...overrides,
  };
}

describe("syncCamppuccino", () => {
  it("saves the menu as meals on every day the café opens", async () => {
    const result = await syncCamppuccino(
      db,
      { items: [espresso, camppuccino, earlGrey], openings },
      NOW,
    );
    expect(result).toEqual({
      status: "ok",
      items: 3,
      newItems: 3,
      days: ["2026-12-02", "2026-12-03"],
      openings: 2,
    });

    // One category per section, coffee before tea
    expect(await groupOf("Kaffee")).toMatchObject({
      nameDe: "Camppuccino Kaffee",
      nameEn: "Camppuccino Coffee",
      kind: "cafe",
      icon: "coffee",
      sortOrder: 1000,
      showOnHome: false,
    });
    expect(await groupOf("Tee")).toMatchObject({
      nameDe: "Camppuccino Tee",
      nameEn: "Camppuccino Tea",
      kind: "cafe",
      icon: "leaf",
      sortOrder: 1001,
    });

    const [meal] = await db
      .select()
      .from(meals)
      .where(eq(meals.name, "Camppuccino"));
    expect(meal).toMatchObject({
      priceStudentCents: 150,
      priceEmployeeCents: 150,
      priceGuestCents: 150,
      lastServedOn: "2026-12-03",
    });

    expect(await cafeHistory()).toEqual([
      { date: "2026-12-02", name: "Espresso", position: 0 },
      { date: "2026-12-02", name: "Camppuccino", position: 1 },
      { date: "2026-12-02", name: "Earl Grey Noblese", position: 2 },
      { date: "2026-12-03", name: "Espresso", position: 0 },
      { date: "2026-12-03", name: "Camppuccino", position: 1 },
      { date: "2026-12-03", name: "Earl Grey Noblese", position: 2 },
    ]);
    expect(await db.select().from(camppuccinoOpenings)).toHaveLength(2);
    // No price tracking for the café
    expect(await db.select().from(priceHistory)).toEqual([]);
  });

  it("is idempotent and updates items by name", async () => {
    await syncCamppuccino(db, { items: [espresso], openings }, NOW);
    const [before] = await db.select().from(meals);

    const result = await syncCamppuccino(
      db,
      { items: [{ ...espresso, priceCents: 120 }], openings },
      NOW,
    );
    expect(result.newItems).toBe(0);
    const [after] = await db.select().from(meals);
    expect(after.id).toBe(before.id);
    expect(after.priceStudentCents).toBe(120);
    expect(await cafeHistory()).toHaveLength(2);
    expect(await db.select().from(camppuccinoOpenings)).toHaveLength(2);
    expect(
      await db
        .select()
        .from(categoryGroups)
        .where(eq(categoryGroups.nameDe, "Camppuccino Kaffee")),
    ).toHaveLength(1);
  });

  it("keeps a meal that moves to another section", async () => {
    await syncCamppuccino(db, { items: [earlGrey], openings }, NOW);
    const [before] = await db.select().from(meals);

    await syncCamppuccino(
      db,
      { items: [{ ...earlGrey, section: "Kaffee" }], openings },
      NOW,
    );
    const [after] = await db.select().from(meals);
    expect(after.id).toBe(before.id);
    expect(after.categoryId).not.toBe(before.categoryId);
    const history = await db.select().from(mealHistory);
    expect(history.map((row) => row.categoryId)).toEqual([
      after.categoryId,
      after.categoryId,
    ]);
  });

  it("replaces later days, but keeps today's menu", async () => {
    const today = {
      startsAt: new Date("2026-11-30T09:00:00Z"),
      endsAt: new Date("2026-11-30T11:00:00Z"),
    };
    await syncCamppuccino(
      db,
      { items: [espresso], openings: [today, ...openings] },
      NOW,
    );
    // Later: today's shift is over, Wednesday's was cancelled
    await syncCamppuccino(
      db,
      { items: [espresso], openings: [openings[1]] },
      new Date("2026-11-30T14:00:00Z"),
    );

    expect((await cafeHistory()).map((row) => row.date)).toEqual([
      "2026-11-30",
      "2026-12-03",
    ]);
    expect(await db.select().from(camppuccinoOpenings)).toHaveLength(1);
  });

  it("is kept by the mensa sync, and never matched with mensa meals", async () => {
    await syncCamppuccino(db, { items: [espresso], openings }, NOW);

    // The mensa serves a dish with the same name on Wednesday …
    await syncMenu(db, {
      date: "2026-12-02",
      status: "open",
      items: [mensaItem({ name: "Espresso", types: [] })],
    });
    expect(
      (await cafeHistory()).filter((row) => row.date === "2026-12-02"),
    ).toHaveLength(2);
    expect(await db.select().from(meals)).toHaveLength(2);

    // … and is closed on Thursday
    await syncMenu(db, { date: "2026-12-03", status: "closed" });
    expect(
      (await cafeHistory()).filter((row) => row.date === "2026-12-03"),
    ).toEqual([{ date: "2026-12-03", name: "Espresso", position: 0 }]);
  });
});
