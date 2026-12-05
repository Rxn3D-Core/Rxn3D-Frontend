"use client"

import { Loader2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { BatchCard } from "@/components/pricing-manager/batch-card"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { usePricingBatches } from "@/hooks/use-pricing-manager"

interface PublicationsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  timeZone: string
  canEdit: boolean
}

/** Scheduled, applying, partial and failed publications: cancel or reschedule a scheduled one, retry a partial one. */
export function PublicationsModal({ open, onOpenChange, timeZone, canEdit }: PublicationsModalProps) {
  const { t } = useTranslation()
  const batches = usePricingBatches(open)
  return (
    <PmModal
      open={open}
      onOpenChange={onOpenChange}
      testId="pm-publications-modal"
      title={t("pricingManager.publications.title", "Publications")}
      description={t("pricingManager.publications.description", "Price changes that are scheduled, applying, or need attention.")}
    >
      {batches.isLoading ? (
        <div className="flex items-center gap-2 text-base text-gray-700">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          {t("pricingManager.publications.loading", "Loading...")}
        </div>
      ) : (batches.data ?? []).length === 0 ? (
        <p className="text-base text-gray-700" data-testid="pm-publications-empty">
          {t("pricingManager.publications.empty", "No scheduled or unfinished publications.")}
        </p>
      ) : (
        <div className="flex flex-col gap-3">
          {(batches.data ?? []).map((b) => (
            <BatchCard key={b.id} batch={b} timeZone={timeZone} canEdit={canEdit} />
          ))}
        </div>
      )}
    </PmModal>
  )
}
