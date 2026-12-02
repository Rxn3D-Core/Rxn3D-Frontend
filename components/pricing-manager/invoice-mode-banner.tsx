"use client"

import { useTranslation } from "react-i18next"
import type { InvoiceView } from "@/lib/pricing-manager/sections"
import { cn } from "@/lib/utils"

interface InvoiceModeBannerProps {
  value: InvoiceView
  onChange: (value: InvoiceView) => void
}

/**
 * Display toggle only (handoff, invoice mode). It changes which stage-based prices this page shows,
 * never the lab's invoicing mode, so it saves nothing and calls no API.
 */
export function InvoiceModeBanner({ value, onChange }: InvoiceModeBannerProps) {
  const { t } = useTranslation()
  const options: Array<[InvoiceView, string]> = [
    ["stage", t("pricingManager.invoiceMode.stage", "Charge by stage")],
    ["product", t("pricingManager.invoiceMode.product", "Charge by product")],
  ]
  return (
    <div
      data-testid="pm-invoice-banner"
      className="flex flex-col gap-3 rounded-lg border-[1.5px] border-[#E0E0E0] bg-[#F4F8FC] px-4 py-3 lg:flex-row lg:items-center lg:justify-between"
    >
      <div>
        <p className="font-semibold text-gray-900">{t("pricingManager.invoiceMode.title", "Invoice view")}</p>
        <p className="text-base text-gray-700" data-testid="pm-invoice-banner-note">
          {t(
            "pricingManager.invoiceMode.note",
            "Display only. This switch changes which prices you see on this page. It does not change how your lab is billed.",
          )}
        </p>
      </div>
      <div role="radiogroup" aria-label={t("pricingManager.invoiceMode.title", "Invoice view")} className="inline-flex rounded-lg border-[1.5px] border-[#1162A8] bg-white p-1">
        {options.map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={value === id}
            data-testid={`pm-invoice-mode-${id}`}
            onClick={() => onChange(id)}
            className={cn(
              "min-h-[44px] whitespace-nowrap rounded-md px-4 text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
              value === id ? "bg-[#1162A8] text-white" : "text-[#1162A8] hover:bg-[#dfeefb]",
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  )
}
