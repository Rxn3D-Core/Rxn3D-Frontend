"use client"

import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import type { PmSectionDef } from "@/lib/pricing-manager/sections"
import type { PmSectionId } from "@/types/pricing-manager"

interface SectionNavProps {
  sections: readonly PmSectionDef[]
  active: PmSectionId
  onSelect: (id: PmSectionId) => void
}

/** Section tabs across the top of the page, like the prototype (Products, Add-ons, Stages, ...). */
export function SectionNav({ sections, active, onSelect }: SectionNavProps) {
  const { t } = useTranslation()
  return (
    <nav aria-label={t("pricingManager.nav.label", "Pricing sections")} data-testid="pm-section-nav" className="overflow-x-auto border-b border-gray-200 bg-white">
      <ul className="flex min-w-max gap-1 px-4">
        {sections.map((section) => {
          const label = t(`pricingManager.sections.${section.labelKey}`, section.defaultLabel)
          const isActive = section.id === active
          return (
            <li key={section.id}>
              <button
                type="button"
                data-testid={`pm-section-${section.id}`}
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSelect(section.id)}
                className={cn(
                  "relative min-h-[44px] px-4 text-base font-semibold transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                  isActive ? "text-[#1162A8] after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-[#1162A8]" : "text-gray-700 hover:text-[#1162A8]",
                )}
              >
                {label}
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
