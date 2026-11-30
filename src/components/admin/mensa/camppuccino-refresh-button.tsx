"use client";

import { RefreshCw } from "lucide-react";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { SubmitButton } from "@/components/ui/submit-button";
import {
  refreshCamppuccinoMenu,
  type CamppuccinoRefreshState,
} from "@/features/admin/mensa/actions";

/** Loads the Camppuccino's menu and opening times again and shows the result */
export function CamppuccinoRefreshButton() {
  const t = useTranslations("Admin.mensa");
  const [state, action] = useActionState<CamppuccinoRefreshState>(
    refreshCamppuccinoMenu,
    {},
  );
  const { result } = state;

  return (
    <form action={action} className="space-y-1">
      <SubmitButton variant="outline">
        <RefreshCw />
        {t("refreshCamppuccino")}
      </SubmitButton>
      {result && (
        <p className="text-xs text-muted-foreground">
          {result.status === "error" ? (
            <span className="text-destructive">{t("resultError")}</span>
          ) : (
            t("resultCamppuccino", {
              items: result.items,
              newItems: result.newItems,
              days: result.days.length,
            })
          )}
        </p>
      )}
    </form>
  );
}
