"use client";

import { useSyncExternalStore } from "react";

const MINUTE_MS = 60 * 1000;

function subscribeToMinutes(onChange: () => void) {
  const interval = setInterval(onChange, 10 * 1000);
  return () => clearInterval(interval);
}

/**
 * The current time rounded down to the minute, updated while the page is open (so the rating
 * form opens at 11:30 and the Camppuccino status changes without a reload); `null` on the server
 */
export function useNow() {
  return useSyncExternalStore(
    subscribeToMinutes,
    () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS,
    () => null,
  );
}
