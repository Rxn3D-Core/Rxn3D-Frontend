"use client"

import { Box, ChevronsLeft, ChevronsRight, FlaskConical, Layers3, PlusSquare, Settings2, Workflow, Wrench } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import type { PmSectionDef } from "@/lib/pricing-manager/sections"
import type { PmSectionId } from "@/types/pricing-manager"

const ICONS: Record<PmSectionId, React.ComponentType<{ className?: string }>> = {
  products: Box,
  addons: PlusSquare,
  stages: Workflow,
  repeat_stages: Workflow,
  materials: FlaskConical,
  abutments: Layers3,
  implants: Wrench,
  advanced_fields: Settings2,
}

interface SectionNavProps {
  sections: readonly PmSectionDef[]
  active: PmSectionId
  onSelect: (id: PmSectionId) => void
  collapsed: boolean
  onToggleCollapsed: () => void
  /** Draft changes per section are not known client side; this marks the sections with unpublished edits when the API says so. */
  extra?: React.ReactNode
}

/** Section sidebar: collapsible to icons only, with tooltips (handoff, navigation). */
export function SectionNav({ sections, active, onSelect, collapsed, onToggleCollapsed, extra }: SectionNavProps) {
  const { t } = useTranslation()
  return (
    <TooltipProvider delayDuration={0}>
      <nav
        aria-label={t("pricingManager.nav.label", "Pricing sections")}
        data-testid="pm-section-nav"
        className={cn("flex shrink-0 flex-col border-r border-[#d9d9d9] bg-white transition-all duration-300", collapsed ? "w-16" : "w-64")}
      >
        <div className={cn("flex items-center border-b border-[#d9d9d9] py-3", collapsed ? "justify-center px-2" : "justify-between px-4")}>
          {collapsed ? null : <span className="truncate text-lg font-bold text-gray-900">{t("pricingManager.title", "Pricing Manager")}</span>}
          <button
            type="button"
            data-testid="pm-nav-toggle"
            onClick={onToggleCollapsed}
            aria-label={collapsed ? t("pricingManager.nav.expand", "Expand sections") : t("pricingManager.nav.collapse", "Collapse sections")}
            aria-expanded={!collapsed}
            className="inline-flex h-11 w-11 items-center justify-center rounded-md text-[#1162a8] hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162a8]/40"
          >
            {collapsed ? <ChevronsRight className="h-5 w-5" aria-hidden="true" /> : <ChevronsLeft className="h-5 w-5" aria-hidden="true" />}
          </button>
        </div>
        <ul className="flex flex-col gap-1 p-2">
          {sections.map((section) => {
            const Icon = ICONS[section.id]
            const label = t(`pricingManager.sections.${section.labelKey}`, section.defaultLabel)
            const isActive = section.id === active
            const button = (
              <button
                type="button"
                data-testid={`pm-section-${section.id}`}
                aria-current={isActive ? "page" : undefined}
                aria-label={collapsed ? label : undefined}
                onClick={() => onSelect(section.id)}
                className={cn(
                  "flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 text-left text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                  collapsed && "justify-center px-0",
                  isActive ? "bg-[#dfeefb] text-[#1162A8]" : "text-gray-800 hover:bg-[#f0f7fd]",
                )}
              >
                <Icon className="h-5 w-5 shrink-0" aria-hidden="true" />
                {collapsed ? null : <span className="truncate">{label}</span>}
              </button>
            )
            return (
              <li key={section.id}>
                {collapsed ? (
                  <Tooltip>
                    <TooltipTrigger asChild>{button}</TooltipTrigger>
                    <TooltipContent side="right" className="text-base">
                      {label}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  button
                )}
              </li>
            )
          })}
        </ul>
        {extra}
      </nav>
    </TooltipProvider>
  )
}
