"use client"

import { ClipboardCheck } from "lucide-react"
import { useTranslation } from "react-i18next"

interface ApplyChangesButtonProps {
  count: number
  onClick: () => void
}

/**
 * Floating "Apply changes" button (no bottom save bar). It follows the editing context in the bottom
 * right corner and opens Review price changes.
 */
export function ApplyChangesButton({ count, onClick }: ApplyChangesButtonProps) {
  const { t } = useTranslation()
  if (count <= 0) return null
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="pm-apply-changes"
      className="fixed bottom-6 right-6 z-40 inline-flex min-h-[56px] items-center gap-3 rounded-full bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] px-6 text-base font-semibold text-white shadow-lg transition hover:brightness-110 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1162A8]/40"
    >
      <ClipboardCheck className="h-6 w-6" aria-hidden="true" />
      {t("pricingManager.apply.button", "Apply changes")}
      <span className="rounded-full bg-white/25 px-2.5 py-0.5" data-testid="pm-apply-count">
        {count}
      </span>
    </button>
  )
}
