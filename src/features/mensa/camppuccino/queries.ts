import "server-only";

import { asc, gt } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";

import { berlinDateTime, today } from "@/lib/date";
import { db } from "@/lib/db";
import { camppuccinoOpenings } from "@/lib/db/schema";
import { MENSA_CACHE_TAG, MENSA_DATA_CACHE_LIFE } from "../cache";
import type { OpeningTimes } from "./opening-state";

/**
 * Opening windows of the Camppuccino from today on (including today's past ones, for the
 * day's hours), sorted. Cached like the menu: every sync invalidates the mensa tag.
 */
export async function getCamppuccinoOpenings(): Promise<OpeningTimes[]> {
  "use cache: remote";
  cacheTag(MENSA_CACHE_TAG);
  cacheLife(MENSA_DATA_CACHE_LIFE);

  const rows = await db
    .select()
    .from(camppuccinoOpenings)
    .where(gt(camppuccinoOpenings.endsAt, berlinDateTime(today(), "00:00")))
    .orderBy(asc(camppuccinoOpenings.startsAt));
  return rows.map((row) => ({
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
  }));
}
