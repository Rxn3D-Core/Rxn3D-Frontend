"use client"

import { useTranslation } from "react-i18next"
import type { PmScopeType } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

interface ScopeBarProps {
  value: PmScopeType
  onChange: (type: PmScopeType) => void
  /** Scopes that are live. Lab Default is always on. */
  enabled: readonly PmScopeType[]
  /** Selector for the chosen office or group (Individual Connections and Groups). */
  children?: React.ReactNode
}

/** Scope order from the handoff: Lab Default, Individual Connections, Groups. */
export function ScopeBar({ value, onChange, enabled, children }: ScopeBarProps) {
  const { t } = useTranslation()
  const options: Array<[PmScopeType, string]> = [
    ["lab", t("pricingManager.scope.labDefault", "Lab Default")],
    ["office", t("pricingManager.scope.connections", "Individual Connections")],
    ["group", t("pricingManager.scope.groups", "Groups")],
  ]
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-center" data-testid="pm-scope-bar">
      <div role="radiogroup" aria-label={t("pricingManager.scope.label", "Pricing scope")} className="inline-flex flex-wrap rounded-lg border-[1.5px] border-[#E0E0E0] bg-white p-1">
        {options.map(([id, label]) => {
          const on = enabled.includes(id)
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={value === id}
              aria-disabled={!on}
              disabled={!on}
              title={on ? undefined : t("pricingManager.scope.comingNext", "Not available yet")}
              data-testid={`pm-scope-${id}`}
              onClick={() => onChange(id)}
              className={cn(
                "min-h-[44px] rounded-md px-4 text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8] disabled:cursor-not-allowed disabled:opacity-40",
                value === id ? "bg-[#1162A8] text-white" : "text-gray-800 hover:bg-[#dfeefb]",
              )}
            >
              {label}
            </button>
          )
        })}
      </div>
      {children}
    </div>
  )
}
