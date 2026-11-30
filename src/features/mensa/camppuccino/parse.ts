import { addDays, berlinDateTime, isoWeekday, type IsoDate } from "@/lib/date";
import { menuContentSchema, type CamppuccinoStatus } from "./fetch";

/** Days from today for which the weekly hours are turned into opening windows */
export const OPENING_DAYS = 14;

/**
 * Sections of the café's page that aren't copied (lowercase): cup deposit and to-go cups are
 * no drinks
 */
const SKIPPED_SECTIONS = new Set(["to go oder vor ort genießen"]);

export type CamppuccinoItem = {
  /** Section title on the café's page, e.g. "Kaffee"; becomes the item's category */
  section: string;
  name: string;
  /** `null` if the price text isn't a price */
  priceCents: number | null;
  /** `"ab"` for price ranges (the lower bound is in `priceCents`), the raw text if unparseable */
  priceNote: string | null;
};

export type OpeningWindow = { startsAt: Date; endsAt: Date };

/** Items of the enabled menu sections (except the skipped ones), in the order of the café's page */
export function menuItems(status: CamppuccinoStatus): CamppuccinoItem[] {
  return status.sections
    .filter(
      (section) =>
        section.kind === "menu" &&
        section.enabled &&
        section.title.trim() &&
        !SKIPPED_SECTIONS.has(section.title.trim().toLowerCase()),
    )
    .flatMap((section) =>
      menuContentSchema
        .parse(section.content)
        .items.filter((item) => item.name.trim())
        .map((item) => {
          const priceText = emptyToNull(item.price);
          const price = priceText ? parsePrice(priceText) : null;
          return {
            section: section.title.trim(),
            name: item.name.trim(),
            priceCents: price?.cents ?? null,
            priceNote: price ? (price.range ? "ab" : null) : priceText,
          };
        }),
    );
}

const AMOUNT = String.raw`(\d+)(?:[.,](\d{1,2}))?`;
const PRICE = new RegExp(
  String.raw`^€?\s*${AMOUNT}\s*€?(?:\s*[-–]\s*€?\s*${AMOUNT}\s*€?)?$`,
);

/** `1.00 €`, `1,50€` → cents; `0.30 € - 0.50 €` → the lower bound. `null` for anything else */
export function parsePrice(
  text: string,
): { cents: number; range: boolean } | null {
  const match = text.trim().match(PRICE);
  if (!match) return null;
  const [, euros, decimals = "0", upperEuros] = match;
  return {
    cents: Number(euros) * 100 + Number(decimals.padEnd(2, "0")),
    range: upperEuros !== undefined,
  };
}

/**
 * Absolute opening windows, combined the way the café's page does it: the weekly hours (or the
 * day's exception instead) unless the café only opens for staffed shifts, plus the staffed
 * shifts unless it only has regular hours. Sorted; overlapping or touching windows merged.
 */
export function openingWindows(
  status: CamppuccinoStatus,
  today: IsoDate,
  days = OPENING_DAYS,
): OpeningWindow[] {
  const { openMode } = status.venue;
  const windows: OpeningWindow[] = [];

  if (openMode !== "staffed") {
    for (let i = 0; i < days; i++) {
      const date = addDays(today, i);
      const exception = status.upcomingExceptions.find(
        (entry) => entry.date === date,
      );

      if (exception?.kind === "closed") continue;
      if (exception?.kind === "open") {
        if (exception.startTime && exception.endTime) {
          windows.push(
            localWindow(date, exception.startTime, exception.endTime),
          );
        }
        continue;
      }

      const weekday = isoWeekday(date) % 7; // 0 = Sunday, as in the café's data
      for (const rule of status.openingRules) {
        if (rule.weekday === weekday) {
          windows.push(localWindow(date, rule.startTime, rule.endTime));
        }
      }
    }
  }

  if (openMode !== "regular") {
    for (const shift of status.upcomingOpenings) {
      windows.push({
        startsAt: new Date(shift.startsAt),
        endsAt: new Date(shift.endsAt),
      });
    }
  }

  return mergeWindows(windows);
}

function localWindow(date: IsoDate, start: string, end: string): OpeningWindow {
  return {
    startsAt: berlinDateTime(date, start),
    endsAt: berlinDateTime(date, end),
  };
}

function mergeWindows(windows: OpeningWindow[]): OpeningWindow[] {
  const sorted = windows
    .filter((entry) => entry.endsAt > entry.startsAt)
    .sort((a, b) => a.startsAt.getTime() - b.startsAt.getTime());

  const merged: OpeningWindow[] = [];
  for (const entry of sorted) {
    const last = merged.at(-1);
    if (last && entry.startsAt <= last.endsAt) {
      if (entry.endsAt > last.endsAt) last.endsAt = entry.endsAt;
    } else {
      merged.push({ ...entry });
    }
  }
  return merged;
}

function emptyToNull(text: string | null | undefined): string | null {
  const trimmed = text?.trim();
  return trimmed ? trimmed : null;
}
