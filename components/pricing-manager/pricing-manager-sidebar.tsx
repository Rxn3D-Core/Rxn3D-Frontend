"use client"

import { Suspense, useEffect, useState } from "react"
import Link from "next/link"
import { usePathname, useSearchParams } from "next/navigation"
import { Activity, BadgeDollarSign, ChevronsLeft, ChevronsRight, CircleDollarSign, CircleDot, History, Users } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { PRICING_MANAGER_PATH } from "@/lib/pricing-manager/sections"
import { readUiValue, writeUiValue } from "@/lib/pricing-manager/ui-storage"
import { cn } from "@/lib/utils"

type Item = {
  id: string
  label: string
  href: string
  icon: React.ReactNode
  sub?: boolean
  help?: string
  active: boolean
}

/** "Lab tools" side menu for the Pricing Manager pages, as in the prototype: the three scopes and the change log sit under Pricing Manager. */
function Menu() {
  const { t } = useTranslation()
  const pathname = usePathname() ?? ""
  const params = useSearchParams()
  const [collapsed, setCollapsed] = useState(false)
  useEffect(() => {
    if (readUiValue("lab-menu-collapsed") === "1") setCollapsed(true)
  }, [])
  const toggle = () =>
    setCollapsed((v) => {
      writeUiValue("lab-menu-collapsed", v ? "0" : "1")
      return !v
    })

  const onPage = pathname === PRICING_MANAGER_PATH
  const scope = params?.get("scope") === "office" || params?.get("scope") === "group" ? params.get("scope") : "lab"
  const items: Item[] = [
    { id: "slip-activity", label: t("menu.Slip activity", "Slip activity"), href: "/lab-tools/slip-activity", icon: <Activity className="h-4 w-4" />, active: false },
    { id: "pricing-manager", label: t("pricingManager.title", "Pricing Manager"), href: PRICING_MANAGER_PATH, icon: <BadgeDollarSign className="h-4 w-4" />, active: pathname.startsWith(PRICING_MANAGER_PATH) },
    {
      id: "scope-lab",
      label: t("pricingManager.scope.labDefault", "Lab Default"),
      href: PRICING_MANAGER_PATH,
      icon: <CircleDollarSign className="h-4 w-4" />,
      sub: true,
      active: onPage && scope === "lab",
      help: t("pricingManager.scope.labHelp", "Default prices for all connected offices, labs, and vendors unless a group or individual price overrides them."),
    },
    {
      id: "scope-office",
      label: t("pricingManager.scope.connections", "Individual Connections"),
      href: `${PRICING_MANAGER_PATH}?scope=office`,
      icon: <CircleDot className="h-4 w-4" />,
      sub: true,
      active: onPage && scope === "office",
      help: t("pricingManager.scope.officeHelp", "An individual connection can be an office, lab, or vendor. Its prices take priority over group prices and lab defaults."),
    },
    {
      id: "scope-group",
      label: t("pricingManager.scope.groups", "Groups"),
      href: `${PRICING_MANAGER_PATH}?scope=group`,
      icon: <Users className="h-4 w-4" />,
      sub: true,
      active: onPage && scope === "group",
      help: t("pricingManager.scope.groupHelp", "A connection inherits its group prices unless it has an individual override."),
    },
    {
      id: "logs",
      label: t("pricingManager.logs.link", "Price Change Logs"),
      href: `${PRICING_MANAGER_PATH}/change-logs`,
      icon: <History className="h-4 w-4" />,
      sub: true,
      active: pathname.startsWith(`${PRICING_MANAGER_PATH}/change-logs`),
    },
  ]

  return (
    <TooltipProvider delayDuration={0}>
      <nav
        aria-label={t("pricingManager.labTools", "Lab tools")}
        data-testid="pm-lab-menu"
        className={cn("flex shrink-0 flex-col border-r border-[#d9d9d9] bg-white transition-all duration-300", collapsed ? "w-14" : "w-72")}
      >
        <div className={cn("flex items-center border-b border-[#d9d9d9] py-4", collapsed ? "justify-center px-2" : "justify-between px-4")}>
          {collapsed ? null : <span className="truncate text-lg font-bold">{t("pricingManager.labTools", "Lab tools")}</span>}
          <button
            type="button"
            data-testid="pm-nav-toggle"
            onClick={toggle}
            aria-label={collapsed ? t("pricingManager.nav.expand", "Expand sidebar") : t("pricingManager.nav.collapse", "Collapse sidebar")}
            aria-expanded={!collapsed}
            className="rounded-md p-2 text-[#1162a8] transition-colors hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162a8]/40"
          >
            {collapsed ? <ChevronsRight className="h-4 w-4" aria-hidden="true" /> : <ChevronsLeft className="h-4 w-4" aria-hidden="true" />}
          </button>
        </div>
        <ul className="flex flex-col py-1">
          {items.map((item) => {
            const link = (
              <Link
                href={item.href}
                data-testid={`pm-menu-${item.id}`}
                aria-current={item.active ? "page" : undefined}
                aria-label={collapsed ? item.label : undefined}
                className={cn(
                  "flex min-w-0 flex-1 items-center gap-2 py-3.5 text-base font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                  collapsed ? "justify-center px-0" : item.sub ? "pl-10 pr-2" : "px-6",
                  item.active ? "border-l-4 border-[#1162a8] bg-[#dfeefb] text-[#1162a8]" : "border-l-4 border-transparent text-[#000000] hover:bg-gray-100",
                )}
              >
                <span className="shrink-0 text-[#1162a8]">{item.icon}</span>
                {collapsed ? null : <span className="truncate">{item.label}</span>}
              </Link>
            )
            return (
              <li key={item.id} className={cn("flex items-center", item.active && "bg-[#dfeefb]")}>
                {collapsed ? (
                  <Tooltip>
                    <TooltipTrigger asChild>{link}</TooltipTrigger>
                    <TooltipContent side="right" className="text-base">
                      {item.label}
                    </TooltipContent>
                  </Tooltip>
                ) : (
                  link
                )}
                {!collapsed && item.help ? (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-label={`${t("pricingManager.help", "Help")}: ${item.label}`}
                        className="mr-3 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#b8c4d0] bg-white text-base font-semibold text-[#5a6b7c] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                      >
                        ?
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="right" className="max-w-xs text-base">
                      {item.help}
                    </TooltipContent>
                  </Tooltip>
                ) : null}
              </li>
            )
          })}
        </ul>
      </nav>
    </TooltipProvider>
  )
}

export function PricingManagerSidebar() {
  return (
    <Suspense fallback={<div className="w-72 shrink-0 border-r border-[#d9d9d9] bg-white" />}>
      <Menu />
    </Suspense>
  )
}
