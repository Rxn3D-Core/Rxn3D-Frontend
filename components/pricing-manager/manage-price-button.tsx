"use client"

import Link from "next/link"
import { BadgeDollarSign } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/contexts/auth-context"
import { pricingManagerAccess } from "@/lib/pricing-manager/access"
import { pricingManagerHref } from "@/lib/pricing-manager/sections"
import type { PmSectionId } from "@/types/pricing-manager"

/**
 * RXN-162: "Manage Price" in the title bar of a Product Management page. Opens the Pricing Manager on the section
 * that prices this page's records. Hidden for users without access to prices.
 */
export function ManagePriceButton({ section }: { section: PmSectionId }) {
  const { t } = useTranslation()
  const { isSuperadmin, isActingAsLabAdmin, hasPermission } = useAuth()
  const access = pricingManagerAccess({ fullAccess: isSuperadmin || isActingAsLabAdmin, hasPermission })
  if (access === "none") return null
  return (
    <Link
      href={pricingManagerHref(section)}
      data-testid="pm-manage-price"
      className="inline-flex h-9 items-center gap-2 rounded-md border border-[#1162a8] bg-white px-3 text-sm font-medium text-[#1162a8] transition-colors hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162a8]/40"
    >
      <BadgeDollarSign className="h-4 w-4" aria-hidden="true" />
      {t("pricingManager.entry.manage", "Manage Price")}
    </Link>
  )
}
