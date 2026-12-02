"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { BadgeDollarSign } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/contexts/auth-context"
import { pricingManagerAccess } from "@/lib/pricing-manager/access"
import { pricingManagerHref, sectionDef, sectionForProductManagementPath } from "@/lib/pricing-manager/sections"

/**
 * Entry point inside the Product Management modules (RXN-162): a slim bar that opens the Pricing
 * Manager on the section that prices this module. Hidden when the user cannot view prices or the
 * module has no pricing view (categories, shades, tooth mapping, ...).
 */
export function PricingManagerEntry() {
  const { t } = useTranslation()
  const pathname = usePathname()
  const { isSuperadmin, isActingAsLabAdmin, hasPermission } = useAuth()
  const section = sectionForProductManagementPath(pathname)
  const access = pricingManagerAccess({ fullAccess: isSuperadmin || isActingAsLabAdmin, hasPermission })
  if (!section || access === "none") return null
  const def = sectionDef(section)
  const label = t(`pricingManager.sections.${def?.labelKey ?? section}`, def?.defaultLabel ?? section)

  return (
    <div
      data-testid="pm-product-management-entry"
      className="flex flex-wrap items-center justify-between gap-2 border-b border-[#d9d9d9] bg-[#F4F8FC] px-4 py-2"
    >
      <p className="text-base text-gray-800">
        {t("pricingManager.entry.text", "Edit the prices of these records for your lab, offices and groups.")}
      </p>
      <Link
        href={pricingManagerHref(section)}
        data-testid="pm-product-management-link"
        className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-base font-medium text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
      >
        <BadgeDollarSign className="h-5 w-5" aria-hidden="true" />
        {access === "edit"
          ? t("pricingManager.entry.edit", "Open {{section}} prices in Pricing Manager", { section: label })
          : t("pricingManager.entry.view", "View {{section}} prices in Pricing Manager", { section: label })}
      </Link>
    </div>
  )
}
