import "server-only";

import { revalidateTag } from "next/cache";

import { today } from "@/lib/date";
import { db } from "@/lib/db";
import { MENSA_CACHE_TAG } from "../cache";
import { fetchCamppuccino } from "./fetch";
import { menuItems, openingWindows } from "./parse";
import { syncCamppuccino, type CamppuccinoSyncResult } from "./sync";

export type CamppuccinoRefreshResult =
  CamppuccinoSyncResult | { status: "error"; error: string };

/**
 * Loads the Camppuccino's menu and opening times and saves them. On failure (unreachable,
 * changed format) the stored data stays as it is.
 */
export async function refreshCamppuccino(): Promise<CamppuccinoRefreshResult> {
  try {
    const status = await fetchCamppuccino();
    const result = await syncCamppuccino(db, {
      items: menuItems(status),
      openings: openingWindows(status, today()),
    });
    revalidateTag(MENSA_CACHE_TAG, "max");
    console.info("[camppuccino] Refreshed", result);
    return result;
  } catch (error) {
    console.error("[camppuccino] Failed to refresh", error);
    return { status: "error", error: String(error) };
  }
}
