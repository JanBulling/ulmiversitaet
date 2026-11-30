import { refreshCamppuccino } from "@/features/mensa/camppuccino/refresh";
import { isAuthorizedCronRequest } from "@/lib/cron";

export const maxDuration = 60;

/**
 * Daily, early in the morning: copies the Camppuccino's menu and opening times (also on
 * weekends, so the menu days of the coming week are up to date)
 */
export async function GET(request: Request) {
  if (!isAuthorizedCronRequest(request)) {
    return new Response("Unauthorized", { status: 401 });
  }

  const result = await refreshCamppuccino();
  return Response.json(result, {
    status: result.status === "error" ? 500 : 200,
  });
}
