import { today, type IsoDate } from "@/lib/date";

/** An opening window as sent to the browser (ISO timestamps) */
export type OpeningTimes = { startsAt: string; endsAt: string };

export type OpeningState =
  { open: true; until: Date } | { open: false; next: Date | null };

/**
 * Whether the Camppuccino is open at `now`, and until when (or when it opens next). Expects
 * the windows sorted and merged, as the sync stores them.
 */
export function openingState(
  windows: OpeningTimes[],
  now: number,
): OpeningState {
  for (const window of windows) {
    const start = Date.parse(window.startsAt);
    const end = Date.parse(window.endsAt);
    if (end <= now) continue;
    if (start <= now) return { open: true, until: new Date(end) };
    return { open: false, next: new Date(start) };
  }
  return { open: false, next: null };
}

/** The day (in Berlin) of the current or next opening, `null` if none is known */
export function nextOpeningDay(
  windows: OpeningTimes[],
  now: number = Date.now(),
): IsoDate | null {
  const next = windows.find((window) => Date.parse(window.endsAt) > now);
  return next ? today(new Date(next.startsAt)) : null;
}
