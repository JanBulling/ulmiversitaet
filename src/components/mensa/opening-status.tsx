"use client";

import { useFormatter, useTranslations } from "next-intl";

import { Skeleton } from "@/components/ui/skeleton";
import { addDays, today } from "@/lib/date";
import { cn } from "@/lib/utils";
import {
  openingState,
  type OpeningTimes,
} from "@/features/mensa/camppuccino/opening-state";
import { useNow } from "./use-now";

/**
 * "Geöffnet bis 14:00" / "Geschlossen" (with `detailed`: "· öffnet morgen um 12:00") for the
 * Camppuccino. Computed in the browser, so cached pages are never wrong about the time; the
 * server render is a placeholder.
 */
export function OpeningStatus({
  openings,
  detailed = false,
  className,
}: {
  openings: OpeningTimes[];
  detailed?: boolean;
  className?: string;
}) {
  const t = useTranslations("Camppuccino");
  const format = useFormatter();
  const now = useNow();

  if (now === null) return <Skeleton className={cn("h-4 w-28", className)} />;

  const state = openingState(openings, now);
  const time = (date: Date) =>
    format.dateTime(date, { hour: "2-digit", minute: "2-digit" });

  let text: string;
  if (state.open) {
    text = t("openUntil", { time: time(state.until) });
  } else if (detailed && state.next) {
    const day = today(state.next);
    const nowDay = today(new Date(now));
    const when =
      day === nowDay
        ? t("todayAt", { time: time(state.next) })
        : day === addDays(nowDay, 1)
          ? t("tomorrowAt", { time: time(state.next) })
          : t("dayAt", {
              day: format.dateTime(state.next, {
                weekday: "short",
                day: "numeric",
                month: "short",
              }),
              time: time(state.next),
            });
    text = t("closedOpens", { when });
  } else {
    text = t("closed");
  }

  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <span
        className={cn(
          "size-2 shrink-0 rounded-full",
          state.open ? "bg-success" : "bg-muted-foreground/50",
        )}
        aria-hidden
      />
      {text}
    </span>
  );
}
