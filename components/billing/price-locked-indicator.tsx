"use client"

import { Lock } from "lucide-react"
import { useTranslation } from "react-i18next"
import { readPriceLock, type PriceLockFields } from "@/lib/pricing-manager/price-lock"
import { formatInstant, normalizeTimeZone } from "@/lib/timezone/index"
import { readViewerTimeZone } from "@/lib/timezone/viewer"
import { cn } from "@/lib/utils"

interface PriceLockedIndicatorProps {
  invoice: PriceLockFields | null | undefined
  /** `badge` is a compact chip for lists; `note` adds the sentence about Regenerate. */
  variant?: "badge" | "note"
  className?: string
  testId?: string
}

/**
 * "Price locked" with the date the invoice was priced (RXN-162 FE-4). Invoices keep the price they were created
 * with; a later price change never moves them. Renders nothing for an invoice without a lock.
 */
export function PriceLockedIndicator({ invoice, variant = "badge", className, testId = "price-locked-indicator" }: PriceLockedIndicatorProps) {
  const { t } = useTranslation()
  const lock = readPriceLock(invoice)
  if (!lock.locked) return null
  const when = lock.pricedAt ? formatInstant(lock.pricedAt, normalizeTimeZone(readViewerTimeZone()), "date") : null
  return (
    <div className={cn("flex flex-col gap-1", className)} data-testid={testId} data-lock-state={lock.state ?? undefined}>
      <span className="inline-flex w-fit items-center gap-1.5 rounded-full bg-[#E8F1FA] px-3 py-1 text-base font-medium text-[#0B4A82]">
        <Lock className="h-4 w-4" aria-hidden="true" />
        {t("priceLock.label", "Price locked")}
        {when ? <span className="font-normal" data-testid={`${testId}-date`}>{t("priceLock.pricedOn", "priced {{date}}", { date: when })}</span> : null}
      </span>
      {variant === "note" ? (
        <p className="text-base text-gray-700" data-testid={`${testId}-note`}>
          {t("priceLock.note", "These prices stay as they are. Price changes made later do not change this invoice, and Regenerate keeps the locked prices.")}
        </p>
      ) : null}
    </div>
  )
}
