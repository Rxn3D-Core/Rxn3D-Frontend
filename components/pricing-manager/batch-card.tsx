"use client"

import { useState } from "react"
import { CheckCircle2, Clock, Loader2, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { ScheduleFields } from "@/components/pricing-manager/schedule-fields"
import { useBatchActions } from "@/hooks/use-pricing-manager"
import { useToast } from "@/hooks/use-toast"
import { checkSchedule } from "@/lib/pricing-manager/schedule"
import { formatInstant } from "@/lib/timezone"
import type { PmBatch } from "@/types/pricing-manager"

interface BatchCardProps {
  batch: PmBatch
  timeZone: string
  canEdit: boolean
}

/**
 * One publication: progress while it applies, retry for a partial one, cancel or reschedule for a scheduled one.
 * The text never promises a to-the-second switch: a change applies within about 1 to 2 minutes.
 */
export function BatchCard({ batch, timeZone, canEdit }: BatchCardProps) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const actions = useBatchActions()
  const [rescheduling, setRescheduling] = useState(false)
  const [when, setWhen] = useState({ date: "", time: "" })
  const [confirmCancel, setConfirmCancel] = useState(false)
  const check = checkSchedule(when, timeZone)

  const fail = (e: unknown) =>
    toast({ title: t("pricingManager.batch.actionFailed", "Could not update the publication"), description: e instanceof Error ? e.message : undefined, variant: "destructive" })

  const status = batch.status
  const busy = status === "queued" || status === "applying"
  const pct = batch.offices_total > 0 ? Math.round((batch.offices_done / batch.offices_total) * 100) : status === "applied" ? 100 : 0
  const Icon = busy ? Loader2 : status === "applied" ? CheckCircle2 : status === "scheduled" ? Clock : TriangleAlert

  return (
    <div data-testid={`pm-batch-${batch.id}`} data-status={status} className="flex flex-col gap-3 rounded-lg border-[1.5px] border-[#E0E0E0] bg-white p-4">
      <div className="flex flex-wrap items-center gap-3">
        <Icon className={`h-6 w-6 ${busy ? "animate-spin text-[#1162A8]" : status === "applied" ? "text-[#119933]" : status === "scheduled" ? "text-[#1162A8]" : "text-[#B36B00]"}`} aria-hidden="true" />
        <p className="text-base font-semibold text-gray-900" data-testid={`pm-batch-${batch.id}-status`}>
          {t(`pricingManager.batch.status.${status}`, status)}
        </p>
        <span className="text-base text-gray-700">{t("pricingManager.batch.entries", "Changes: {{count}}", { count: batch.entries_count })}</span>
      </div>

      {status === "scheduled" && batch.effective_at ? (
        <p className="text-base text-gray-800" data-testid={`pm-batch-${batch.id}-when`}>
          {t("pricingManager.batch.scheduledFor", "Goes live about {{when}}. It applies within about 1 to 2 minutes of that time, not to the second.", {
            when: formatInstant(batch.effective_at, timeZone),
          })}
        </p>
      ) : null}

      {busy || status === "applied" || status === "partial" ? (
        <div>
          <div className="h-3 w-full overflow-hidden rounded-full bg-gray-100" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={t("pricingManager.batch.progress", "Offices updated")}>
            <div className="h-full bg-[#1162A8] transition-all duration-300" style={{ width: `${pct}%` }} />
          </div>
          <p className="mt-1 text-base text-gray-700" data-testid={`pm-batch-${batch.id}-offices`}>
            {t("pricingManager.batch.offices", "Offices updated: {{done}} of {{total}}", { done: batch.offices_done, total: batch.offices_total })}
            {batch.offices_failed > 0 ? ` · ${t("pricingManager.batch.failedOffices", "Failed: {{count}}", { count: batch.offices_failed })}` : ""}
          </p>
        </div>
      ) : null}

      {busy ? (
        <p className="text-base text-gray-700">
          {t("pricingManager.batch.applying", "The change is applying. Prices switch within about 1 to 2 minutes, not to the second.")}
        </p>
      ) : null}
      {batch.last_error && (status === "partial" || status === "failed") ? (
        <p role="alert" className="text-base text-[#9B0000]" data-testid={`pm-batch-${batch.id}-error`}>
          {batch.last_error}
        </p>
      ) : null}

      {canEdit && (status === "partial" || status === "failed") ? (
        <div>
          <Button type="button" variant="outline" className="h-11 text-base" disabled={actions.retry.isPending} onClick={() => actions.retry.mutate(batch.id, { onError: fail })} data-testid={`pm-batch-${batch.id}-retry`}>
            {t("pricingManager.batch.retry", "Retry the failed offices")}
          </Button>
        </div>
      ) : null}

      {canEdit && status === "scheduled" ? (
        <div className="flex flex-col gap-3">
          {rescheduling ? (
            <>
              <ScheduleFields value={when} onChange={setWhen} timeZone={timeZone} idPrefix={`pm-batch-${batch.id}-resched`} />
              <div className="flex gap-2">
                <Button
                  type="button"
                  className="h-11 text-base"
                  disabled={!check.ok || actions.reschedule.isPending}
                  data-testid={`pm-batch-${batch.id}-resched-save`}
                  onClick={() =>
                    check.ok &&
                    actions.reschedule.mutate(
                      { id: batch.id, effectiveAt: check.iso, timezone: timeZone },
                      { onSuccess: () => setRescheduling(false), onError: fail },
                    )
                  }
                >
                  {t("pricingManager.batch.saveTime", "Save new time")}
                </Button>
                <Button type="button" variant="secondary" className="h-11 text-base" onClick={() => setRescheduling(false)}>
                  {t("pricingManager.common.cancel", "Cancel")}
                </Button>
              </div>
            </>
          ) : confirmCancel ? (
            <div className="flex flex-wrap items-center gap-2" data-testid={`pm-batch-${batch.id}-cancel-confirm`}>
              <span className="text-base text-gray-800">
                {t("pricingManager.batch.cancelAsk", "Cancel this publication? Its changes go back into your draft.")}
              </span>
              <Button type="button" variant="destructive" className="h-11 text-base" disabled={actions.cancel.isPending} data-testid={`pm-batch-${batch.id}-cancel-yes`} onClick={() => actions.cancel.mutate(batch.id, { onSuccess: () => setConfirmCancel(false), onError: fail })}>
                {t("pricingManager.batch.cancelYes", "Cancel publication")}
              </Button>
              <Button type="button" variant="secondary" className="h-11 text-base" onClick={() => setConfirmCancel(false)}>
                {t("pricingManager.batch.keep", "Keep it")}
              </Button>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" className="h-11 text-base" onClick={() => setRescheduling(true)} data-testid={`pm-batch-${batch.id}-resched`}>
                {t("pricingManager.batch.reschedule", "Change the time")}
              </Button>
              <Button type="button" variant="secondary" className="h-11 text-base" onClick={() => setConfirmCancel(true)} data-testid={`pm-batch-${batch.id}-cancel`}>
                {t("pricingManager.batch.cancel", "Cancel publication")}
              </Button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  )
}
