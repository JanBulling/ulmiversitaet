import { and, eq, gt, inArray, sql } from "drizzle-orm";

import { today, type IsoDate } from "@/lib/date";
import {
  camppuccinoOpenings,
  categoryGroups,
  mealCategories,
  mealHistory,
  meals,
} from "@/lib/db/schema";
import type { CategoryIconName } from "../category-icons";
import { cafeCategoryIds, type MensaDatabase } from "../sync/sync-menu";
import type { CamppuccinoItem, OpeningWindow } from "./parse";

/** Raw category of a section of the café's page: "Kaffee" → `CAMPPUCCINO KAFFEE` */
export function camppuccinoCategory(section: string): string {
  return `CAMPPUCCINO ${section.toUpperCase()}`;
}

/** English names and icons of the known sections; others get their German title and a cup */
const SECTION_NAMES_EN: Record<string, string> = {
  Kaffee: "Coffee",
  Tee: "Tea",
};
const SECTION_ICONS: Record<string, CategoryIconName> = { Tee: "leaf" };

export type CamppuccinoSyncResult = {
  status: "ok";
  items: number;
  newItems: number;
  /** Days the café opens, which got the menu in `meal_history` */
  days: IsoDate[];
  openings: number;
};

/**
 * Writes the Camppuccino's menu and opening times:
 * 1. every section gets its own category ("CAMPPUCCINO KAFFEE", "CAMPPUCCINO TEE")
 * 2. each item is matched by name (among Camppuccino meals only) or created as a meal
 * 3. `meal_history` gets the whole menu for every day with an opening from today on. Rows after
 *    today are replaced; today's stay, so the menu (and rating it) doesn't disappear once
 *    today's shift is over
 * 4. `camppuccino_openings` is replaced with the new windows
 *
 * Idempotent. Not one transaction, like the mensa sync: readers go through the cache, which is
 * only invalidated afterwards.
 */
export async function syncCamppuccino(
  db: MensaDatabase,
  { items, openings }: { items: CamppuccinoItem[]; openings: OpeningWindow[] },
  now: Date = new Date(),
): Promise<CamppuccinoSyncResult> {
  const date = today(now);
  const days = [...new Set(openings.map((window) => today(window.startsAt)))]
    .filter((day) => day >= date)
    .sort();
  const servedOn = days.at(-1) ?? date;

  const categoryIds = await ensureCategories(db, [
    ...new Set(items.map((item) => item.section)),
  ]);

  // If two items resolve to the same meal, the first one wins
  const menu = new Map<
    string,
    CamppuccinoItem & { position: number; categoryId: number }
  >();
  let newItems = 0;

  for (const [position, item] of items.entries()) {
    const categoryId = categoryIds.get(item.section)!;
    const values = {
      name: item.name,
      categoryId,
      priceStudentCents: item.priceCents,
      priceEmployeeCents: item.priceCents,
      priceGuestCents: item.priceCents,
      priceNote: item.priceNote,
    };

    const key = sql`lower(regexp_replace(${item.name}::text, '[^[:alnum:]]+', '', 'g'))`;
    const [existing] = await db
      .select({ id: meals.id })
      .from(meals)
      .where(
        and(
          inArray(meals.categoryId, cafeCategoryIds(db)),
          eq(meals.nameKey, key),
        ),
      )
      .limit(1);

    let mealId = existing?.id;
    if (mealId) {
      await db
        .update(meals)
        .set({
          ...values,
          lastServedOn: sql`greatest(${meals.lastServedOn}, ${servedOn}::date)`,
        })
        .where(eq(meals.id, mealId));
    } else {
      [{ id: mealId }] = await db
        .insert(meals)
        .values({ ...values, lastServedOn: servedOn })
        .returning({ id: meals.id });
      newItems++;
    }

    if (!menu.has(mealId)) menu.set(mealId, { ...item, position, categoryId });
  }

  await db
    .delete(mealHistory)
    .where(
      and(
        inArray(mealHistory.categoryId, cafeCategoryIds(db)),
        gt(mealHistory.date, date),
      ),
    );

  const rows = days.flatMap((day) =>
    [...menu].map(([mealId, item]) => ({
      date: day,
      mealId,
      categoryId: item.categoryId,
      name: item.name,
      priceStudentCents: item.priceCents,
      priceEmployeeCents: item.priceCents,
      priceGuestCents: item.priceCents,
      priceNote: item.priceNote,
      position: item.position,
    })),
  );
  if (rows.length > 0) {
    await db
      .insert(mealHistory)
      .values(rows)
      .onConflictDoUpdate({
        target: [mealHistory.date, mealHistory.mealId],
        set: {
          categoryId: sql`excluded.category_id`,
          name: sql`excluded.name`,
          priceStudentCents: sql`excluded.price_student_cents`,
          priceEmployeeCents: sql`excluded.price_employee_cents`,
          priceGuestCents: sql`excluded.price_guest_cents`,
          priceNote: sql`excluded.price_note`,
          position: sql`excluded.position`,
        },
      });
  }

  await db.delete(camppuccinoOpenings);
  if (openings.length > 0) {
    await db.insert(camppuccinoOpenings).values(openings);
  }

  return {
    status: "ok",
    items: menu.size,
    newItems,
    days,
    openings: openings.length,
  };
}

/**
 * The category of each section (by title). New ones are created with a display category of
 * kind `cafe` ("Camppuccino Kaffee"); admins can change it afterwards.
 */
async function ensureCategories(
  db: MensaDatabase,
  sections: string[],
): Promise<Map<string, number>> {
  const ids = new Map<string, number>();

  for (const [index, section] of sections.entries()) {
    const name = camppuccinoCategory(section);
    await db
      .insert(mealCategories)
      .values({ name })
      .onConflictDoNothing({ target: mealCategories.name });
    const [category] = await db
      .select()
      .from(mealCategories)
      .where(eq(mealCategories.name, name));

    if (category.groupId === null) {
      const nameDe = `Camppuccino ${section}`;
      await db
        .insert(categoryGroups)
        .values({
          nameDe,
          nameEn: `Camppuccino ${SECTION_NAMES_EN[section] ?? section}`,
          kind: "cafe",
          color: "#92400e",
          icon: SECTION_ICONS[section] ?? "coffee",
          // After the mensa categories, in the café's order
          sortOrder: 1000 + index,
          showOnHome: false,
        })
        .onConflictDoNothing({ target: categoryGroups.nameDe });
      const [group] = await db
        .select({ id: categoryGroups.id })
        .from(categoryGroups)
        .where(eq(categoryGroups.nameDe, nameDe));
      await db
        .update(mealCategories)
        .set({ groupId: group.id })
        .where(eq(mealCategories.id, category.id));
    }

    ids.set(section, category.id);
  }

  return ids;
}
