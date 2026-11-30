"use client"

import { useTranslation } from "react-i18next"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"

export type ChargeInvoiceKind = "stage" | "product"

/** RXN-90: switches Charge Management between stage (slip) invoices and product invoices. */
export function InvoiceKindTabs({ value, onChange }: { value: ChargeInvoiceKind; onChange: (kind: ChargeInvoiceKind) => void }) {
  const { t } = useTranslation()
  const kinds: ChargeInvoiceKind[] = ["stage", "product"]
  return (
    <TooltipProvider>
      <div
        role="tablist"
        aria-label={t("productInvoicing.kindTabs.label")}
        className="mb-4 inline-flex rounded-lg border-[1.5px] border-gray-200 bg-gray-50 p-1"
        data-testid="charge-invoice-kind-tabs"
      >
        {kinds.map((kind) => {
          const active = value === kind
          const tooltip = t(`productInvoicing.kindTabs.${kind}Tooltip`, { defaultValue: "" })
          const btn = (
            <button
              key={kind}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(kind)}
              data-testid={`charge-invoice-kind-${kind}`}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors duration-200 ${
                active ? "bg-[#1162A8] text-white shadow-sm" : "text-gray-600 hover:bg-white hover:text-gray-900"
              }`}
            >
              {t(`productInvoicing.kindTabs.${kind}`)}
            </button>
          )
          if (!tooltip) return btn
          return (
            <Tooltip key={kind}>
              <TooltipTrigger asChild>{btn}</TooltipTrigger>
              <TooltipContent side="bottom" className="max-w-xs">{tooltip}</TooltipContent>
            </Tooltip>
          )
        })}
      </div>
    </TooltipProvider>
  )
}
