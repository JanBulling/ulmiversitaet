import { z } from "zod";

/** The Camppuccino's public page in the StuVe cloud, linked from the menu */
export const CAMPPUCCINO_URL = "https://cloud.stuve.de/app/venue/public/BDAC4n";

/** The JSON behind that page (the same request the page makes to refresh itself) */
const STATUS_URL = "https://cloud.stuve.de/api/venue/public/BDAC4n/status";

const time = z.string().regex(/^\d{2}:\d{2}$/);

/**
 * The parts of the response we use. It has more (logo, banner, and item images as base64, the
 * live state, labels); zod drops them.
 */
export const camppuccinoStatusSchema = z.object({
  venue: z.object({
    /** `regular`: weekly hours count · `staffed`: only staffed shifts count · `combined`: both */
    openMode: z.enum(["regular", "staffed", "combined"]),
  }),
  /** Weekly hours in local time; `weekday` 0 = Sunday … 6 = Saturday */
  openingRules: z.array(
    z.object({
      weekday: z.number().int().min(0).max(6),
      startTime: time,
      endTime: time,
    }),
  ),
  /** Days that differ from the weekly hours */
  upcomingExceptions: z.array(
    z.object({
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      kind: z.enum(["closed", "open"]),
      startTime: time.nullable(),
      endTime: time.nullable(),
    }),
  ),
  /** Staffed shifts, absolute times */
  upcomingOpenings: z.array(
    z.object({ startsAt: z.iso.datetime(), endsAt: z.iso.datetime() }),
  ),
  sections: z.array(
    z.object({
      kind: z.string(),
      title: z.string(),
      enabled: z.boolean(),
      content: z.unknown(),
    }),
  ),
});

/** `content` of sections with `kind: "menu"` */
export const menuContentSchema = z.object({
  items: z.array(
    z.object({
      name: z.string(),
      price: z.string().nullish(),
    }),
  ),
});

export type CamppuccinoStatus = z.infer<typeof camppuccinoStatusSchema>;

/** Menu and opening data of the Camppuccino (about 1 MB, mostly images) */
export async function fetchCamppuccino(): Promise<CamppuccinoStatus> {
  const response = await fetch(STATUS_URL, {
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    throw new Error(`Camppuccino request failed: ${response.status}`);
  }
  return camppuccinoStatusSchema.parse(await response.json());
}
