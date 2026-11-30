import { ChevronRight, Coffee, ExternalLink } from "lucide-react";
import { getFormatter, getTranslations } from "next-intl/server";
import { cacheLife, cacheTag } from "next/cache";

import { Button } from "@/components/ui/button";
import {
  Panel,
  PanelBody,
  PanelFooter,
  PanelHeader,
} from "@/components/ui/panel";
import { TODAY_CACHE_LIFE } from "@/lib/cache";
import { today, type IsoDate } from "@/lib/date";
import { Link } from "@/lib/i18n/navigation";
import { cn } from "@/lib/utils";
import { MENSA_CACHE_TAG } from "@/features/mensa/cache";
import { CAMPPUCCINO_URL } from "@/features/mensa/camppuccino/fetch";
import { nextOpeningDay } from "@/features/mensa/camppuccino/opening-state";
import { getCamppuccinoOpenings } from "@/features/mensa/camppuccino/queries";
import { OpeningStatus } from "./opening-status";

/**
 * Small card below the mensa section on the home page: whether the Camppuccino is open, linking
 * to its menu on the current or next day it opens. Cached on its own, revalidated every 30
 * minutes for the change of day.
 */
export async function CamppuccinoCard({ className }: { className?: string }) {
  "use cache";
  cacheTag(MENSA_CACHE_TAG);
  cacheLife(TODAY_CACHE_LIFE);

  const [t, openings] = await Promise.all([
    getTranslations("Camppuccino"),
    getCamppuccinoOpenings(),
  ]);

  const day = nextOpeningDay(openings);
  const href =
    day && day > today() ? `/mensa/${day}#camppuccino` : "/mensa#camppuccino";

  return (
    <Panel
      as={Link}
      href={href}
      className={cn(
        "flex items-center gap-4 px-4 py-3 hover:bg-muted",
        className,
      )}
    >
      <Coffee className="size-6 shrink-0 text-primary md:size-8" aria-hidden />
      <div className="min-w-0 flex-1">
        <h2 className="text-lg font-bold">{t("title")}</h2>
        <OpeningStatus
          openings={openings}
          detailed
          className="text-sm text-muted-foreground"
        />
      </div>
      <ChevronRight
        className="size-5 shrink-0 text-muted-foreground"
        aria-hidden
      />
    </Panel>
  );
}

/**
 * The Camppuccino's menu of one day in the menu view (`children`: its category blocks), with
 * the live status and the day's opening hours
 */
export async function CamppuccinoPanel({
  date,
  children,
}: {
  date: IsoDate;
  children: React.ReactNode;
}) {
  const [t, format, openings] = await Promise.all([
    getTranslations("Camppuccino"),
    getFormatter(),
    getCamppuccinoOpenings(),
  ]);

  const time = (iso: string) =>
    format.dateTime(new Date(iso), { hour: "2-digit", minute: "2-digit" });
  const hours = openings
    .filter((window) => today(new Date(window.startsAt)) === date)
    .map((window) => `${time(window.startsAt)}–${time(window.endsAt)}`);

  return (
    <Panel id="camppuccino" className="scroll-mt-24">
      <PanelHeader icon={Coffee} title={t("title")}>
        <OpeningStatus openings={openings} />
      </PanelHeader>
      {hours.length > 0 && (
        <PanelBody className="pb-2 text-sm text-muted-foreground">
          <b>{t("hours")}:</b> {hours.join(", ")}
        </PanelBody>
      )}
      <div className="divide-y divide-border">{children}</div>
      <PanelBody className="pt-2 text-xs text-muted-foreground">
        {t("hoursNote")}
      </PanelBody>
      <PanelFooter>
        <Button variant="outline" asChild>
          <a href={CAMPPUCCINO_URL} target="_blank" rel="noopener noreferrer">
            {t("website")}
            <ExternalLink />
          </a>
        </Button>
      </PanelFooter>
    </Panel>
  );
}
