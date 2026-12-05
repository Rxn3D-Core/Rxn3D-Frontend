import type { PmMoney, PmRepeatMode } from "@/types/pricing-manager"
import { formatMoney } from "./money"

export type PmT = (key: string, fallback: string, options?: Record<string, unknown>) => string

/** A price or, for a repeat-stage rule, "50% of stage price". Blank is "Not set", never $0.00. */
export function amountText(t: PmT, value: PmMoney, mode?: PmRepeatMode | null): string {
  if (mode === "none") return t("pricingManager.repeat.noCharge", "No charge")
  if (mode === "full") return t("pricingManager.repeat.full", "Full stage price")
  if (mode === "percent") {
    return value === null
      ? t("pricingManager.repeat.setPercent", "Set percentage")
      : t("pricingManager.repeat.percentOf", "{{value}}% of stage price", { value: Number(value) })
  }
  return formatMoney(value) || t("pricingManager.price.notSet", "Not set")
}

export function flagText(t: PmT, flag: boolean | null | undefined): string {
  if (flag === null || flag === undefined) return t("pricingManager.price.notSet", "Not set")
  return flag ? t("pricingManager.required.yes", "Required") : t("pricingManager.required.no", "Not required")
}
