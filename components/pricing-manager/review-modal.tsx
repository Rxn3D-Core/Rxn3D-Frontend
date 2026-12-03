"use client"

import { useEffect, useMemo, useRef, useState } from "react"
import { Loader2, TriangleAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { BatchCard } from "@/components/pricing-manager/batch-card"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { ScheduleFields } from "@/components/pricing-manager/schedule-fields"
import { useDiscardDraft, usePricingBatch, usePricingReview, usePublishDraft } from "@/hooks/use-pricing-manager"
import { amountText, flagText } from "@/lib/pricing-manager/format"
import { checkSchedule, newIdempotencyKey } from "@/lib/pricing-manager/schedule"
import { blockerReasonText, incompleteLines, strategyLabel } from "@/lib/pricing-manager/teeth-method"
import { timeZoneLabel } from "@/lib/timezone"
import { teethMethodIncomplete } from "@/services/pricing-manager-service"
import type { PmRepeatMode, PmReviewEntry } from "@/types/pricing-manager"

interface ReviewModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  timeZone: string
  canEdit: boolean
}

function changeText(t: Parameters<typeof amountText>[0], e: PmReviewEntry): { old: string; next: string } {
  if (e.kind === "method") return { old: strategyLabel(t, e.old_mode), next: strategyLabel(t, e.new_mode) }
  if (e.kind === "required") return { old: flagText(t, e.old_flag), next: flagText(t, e.new_flag) }
  if (e.kind === "membership") {
    return e.op === "join"
      ? { old: t("pricingManager.review.notMember", "Not in the group"), next: t("pricingManager.review.joins", "In the group") }
      : { old: t("pricingManager.review.member", "In the group"), next: t("pricingManager.review.leaves", "Not in the group") }
  }
  // Only method rows carry a teeth strategy in the mode columns; every other row has a repeat mode or none.
  const oldMode = e.old_mode as PmRepeatMode | null | undefined
  const newMode = e.new_mode as PmRepeatMode | null | undefined
  return {
    old: amountText(t, e.old, oldMode),
    next: e.op === "clear" && e.new === null ? t("pricingManager.review.inherit", "Inherited") : amountText(t, e.new, newMode),
  }
}

/**
 * Review price changes: every unpublished change across Lab Default, groups and offices (not just the current
 * view), with old and new values, affected and skipped offices and a stale flag. Publish now or schedule in the
 * lab's time zone; after publishing the same dialog follows the batch. Discard asks for confirmation first.
 */
export function ReviewModal({ open, onOpenChange, timeZone, canEdit }: ReviewModalProps) {
  const { t } = useTranslation()
  const review = usePricingReview(open)
  const publish = usePublishDraft()
  const discard = useDiscardDraft()
  const [mode, setMode] = useState<"now" | "schedule">("now")
  const [when, setWhen] = useState({ date: "", time: "" })
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const [batchId, setBatchId] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  // RXN-178: publish refused because a new teeth pricing method is not priced yet; the draft is kept.
  const [incomplete, setIncomplete] = useState<string[] | null>(null)
  const keyRef = useRef<string>("")
  // State updates are async, so two quick clicks need a synchronous lock as well as the idempotency key.
  const sending = useRef(false)
  const batch = usePricingBatch(batchId, open && batchId !== null)

  useEffect(() => {
    if (open) {
      keyRef.current = newIdempotencyKey()
      sending.current = false
      setMode("now")
      setWhen({ date: "", time: "" })
      setConfirmDiscard(false)
      setBatchId(null)
      setError(null)
      setIncomplete(null)
    }
  }, [open])

  const entries = review.data?.entries ?? []
  const totals = review.data?.totals
  const groups = useMemo(() => {
    const map = new Map<string, PmReviewEntry[]>()
    for (const e of entries) {
      const key = `${e.scope_type}:${e.scope_id}`
      map.set(key, [...(map.get(key) ?? []), e])
    }
    return [...map.values()]
  }, [entries])
  const stale = entries.filter((e) => e.stale).length
  const check = checkSchedule(when, timeZone)
  const canPublish = canEdit && entries.length > 0 && !publish.isPending && batchId === null && (mode === "now" || check.ok)

  const doPublish = () => {
    // Guarded against a double click: the button is disabled while pending and the same key is reused anyway.
    if (!canPublish || sending.current) return
    sending.current = true
    setError(null)
    setIncomplete(null)
    publish.mutate(
      mode === "now"
        ? { mode: "now", idempotency_key: keyRef.current }
        : { mode: "schedule", effective_at: check.ok ? check.iso : undefined, timezone: timeZone, idempotency_key: keyRef.current },
      {
        onSuccess: (b) => setBatchId(b.id),
        onError: (e) => {
          sending.current = false
          const missing = teethMethodIncomplete(e)
          if (missing) {
            setIncomplete(incompleteLines(t, missing, entries))
            void review.refetch()
            return
          }
          setError(e instanceof Error ? e.message : t("pricingManager.review.publishFailed", "Could not publish."))
        },
      },
    )
  }

  const doDiscard = () =>
    discard.mutate(undefined, {
      onSuccess: () => onOpenChange(false),
      onError: (e) => {
        setConfirmDiscard(false)
        setError(e instanceof Error ? e.message : t("pricingManager.review.discardFailed", "Could not discard the draft."))
      },
    })

  const showBatch = batchId !== null
  return (
    <PmModal
      open={open}
      onOpenChange={onOpenChange}
      testId="pm-review-modal"
      widthClass="max-w-5xl"
      title={showBatch ? t("pricingManager.review.publishedTitle", "Publication") : t("pricingManager.review.title", "Review price changes")}
      description={
        showBatch
          ? undefined
          : t("pricingManager.review.description", "Every unpublished change in Lab Default, groups and offices. Nothing changes until you publish.")
      }
      footer={
        showBatch ? (
          <Button className="text-base" type="button" onClick={() => onOpenChange(false)} data-testid="pm-review-done">
            {t("pricingManager.review.done", "Done")}
          </Button>
        ) : confirmDiscard ? (
          <div className="flex flex-wrap items-center gap-2" data-testid="pm-discard-confirm">
            <span className="text-base text-gray-800">{t("pricingManager.review.discardAsk", "Discard all draft changes? This cannot be undone.")}</span>
            <Button type="button" variant="destructive" className="h-9 text-base" onClick={doDiscard} disabled={discard.isPending} data-testid="pm-discard-yes">
              {t("pricingManager.review.discardYes", "Discard draft")}
            </Button>
            <Button type="button" variant="secondary" className="h-9 text-base" onClick={() => setConfirmDiscard(false)} data-testid="pm-discard-no">
              {t("pricingManager.review.keepDraft", "Keep draft")}
            </Button>
          </div>
        ) : (
          <>
            {canEdit && entries.length > 0 ? (
              <Button type="button" variant="outline" className="mr-auto h-9 text-base" onClick={() => setConfirmDiscard(true)} data-testid="pm-discard">
                {t("pricingManager.review.discard", "Discard draft")}
              </Button>
            ) : null}
            <Button className="text-base" type="button" variant="secondary" onClick={() => onOpenChange(false)} data-testid="pm-review-close">
              {t("pricingManager.review.back", "Keep editing")}
            </Button>
            <Button className="text-base" type="button" disabled={!canPublish} onClick={doPublish} data-testid="pm-publish">
              {publish.isPending ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
              {mode === "now" ? t("pricingManager.review.publishNow", "Publish now") : t("pricingManager.review.schedule", "Schedule")}
            </Button>
          </>
        )
      }
    >
      {showBatch ? (
        batch.data ? (
          <div className="flex flex-col gap-3">
            <BatchCard batch={batch.data} timeZone={timeZone} canEdit={canEdit} />
          </div>
        ) : (
          <div className="flex items-center gap-2 text-base text-gray-700">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            {t("pricingManager.review.starting", "Starting...")}
          </div>
        )
      ) : (
        <div className="flex flex-col gap-5">
          {review.isLoading ? (
            <div className="flex items-center gap-2 text-base text-gray-700" data-testid="pm-review-loading">
              <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              {t("pricingManager.review.loading", "Loading the draft...")}
            </div>
          ) : review.isError ? (
            <p role="alert" className="text-base text-[#CF0202]" data-testid="pm-review-error">
              {review.error instanceof Error ? review.error.message : t("pricingManager.review.loadFailed", "Could not load the draft.")}
            </p>
          ) : entries.length === 0 ? (
            <p className="text-base text-gray-700" data-testid="pm-review-empty">
              {t("pricingManager.review.empty", "There are no draft changes.")}
            </p>
          ) : (
            <>
              {stale > 0 ? (
                <p className="flex items-start gap-2 rounded-lg bg-[#FFF8EC] px-4 py-3 text-base text-[#6B4200]" data-testid="pm-review-stale-note">
                  <TriangleAlert className="mt-0.5 h-5 w-5 shrink-0" aria-hidden="true" />
                  {t("pricingManager.review.staleNote", "{{count}} changes are out of date: the price changed after you edited it. You can still publish them.", { count: stale })}
                </p>
              ) : null}
              {groups.map((group) => (
                <section key={`${group[0].scope_type}:${group[0].scope_id}`} aria-label={group[0].scope_name} data-testid={`pm-review-scope-${group[0].scope_type}-${group[0].scope_id}`} className="flex flex-col gap-2">
                  <h3 className="text-lg font-semibold text-gray-900">{group[0].scope_name}</h3>
                  <div className="overflow-x-auto rounded-lg border border-gray-200">
                    <table className="w-full min-w-[720px] text-base">
                      <thead>
                        <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left">
                          <th className="px-4 py-2 font-semibold">{t("pricingManager.review.change", "Change")}</th>
                          <th className="px-4 py-2 font-semibold">{t("pricingManager.review.old", "Old")}</th>
                          <th className="px-4 py-2 font-semibold">{t("pricingManager.review.new", "New")}</th>
                          <th className="px-4 py-2 font-semibold">{t("pricingManager.review.affected", "Offices affected")}</th>
                          <th className="px-4 py-2 font-semibold">{t("pricingManager.review.skipped", "Skipped (own price)")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {group.map((e) => {
                          const text = changeText(t, e)
                          return (
                            <tr key={e.entry_id} data-testid={`pm-review-row-${e.scope_type}-${e.scope_id}-${e.field_key}`} className="border-b border-[#EDEEF0] align-top last:border-0">
                              <td className="px-4 py-2">
                                <div className="font-medium text-gray-900">{e.record_name ? `${e.record_name} · ${e.label}` : e.label}</div>
                                {e.kind === "method" ? <MethodNotes entry={e} /> : null}
                                {e.stale ? (
                                  <span data-testid={`pm-review-stale-${e.field_key}`} className="mt-1 inline-flex rounded-full bg-[#FFF1D6] px-2.5 py-0.5 text-base font-medium text-[#8A5200]">
                                    {t("pricingManager.review.stale", "Changed since you edited it")}
                                  </span>
                                ) : null}
                              </td>
                              <td className="px-4 py-2 tabular-nums">{text.old}</td>
                              <td className="px-4 py-2 font-medium tabular-nums">{text.next}</td>
                              <td className="px-4 py-2 tabular-nums">{e.affected_offices}</td>
                              <td className="px-4 py-2 tabular-nums">{e.skipped_offices}</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              ))}
              {totals ? (
                <p className="text-base text-gray-700" data-testid="pm-review-totals">
                  {t("pricingManager.review.totals", "{{entries}} changes · {{affected}} office updates · {{skipped}} skipped", {
                    entries: totals.entries,
                    affected: totals.affected_offices,
                    skipped: totals.skipped_offices,
                  })}
                </p>
              ) : null}

              {canEdit ? (
                <fieldset className="flex flex-col gap-3 rounded-lg border border-gray-200 p-4">
                  <legend className="px-1 font-semibold text-gray-900">{t("pricingManager.review.when", "When should this apply?")}</legend>
                  <label className="flex min-h-[36px] items-center gap-2 text-base text-gray-800">
                    <input type="radio" name="pm-publish-mode" checked={mode === "now"} onChange={() => setMode("now")} data-testid="pm-mode-now" className="h-5 w-5 accent-[#1162A8]" />
                    {t("pricingManager.review.modeNow", "Publish now")}
                  </label>
                  <label className="flex min-h-[36px] items-center gap-2 text-base text-gray-800">
                    <input type="radio" name="pm-publish-mode" checked={mode === "schedule"} onChange={() => setMode("schedule")} data-testid="pm-mode-schedule" className="h-5 w-5 accent-[#1162A8]" />
                    {t("pricingManager.review.modeSchedule", "Schedule for a date and time ({{zone}})", { zone: timeZoneLabel(timeZone) })}
                  </label>
                  {mode === "schedule" ? <ScheduleFields value={when} onChange={setWhen} timeZone={timeZone} idPrefix="pm-schedule" /> : null}
                  <p className="text-base text-gray-700" data-testid="pm-publish-note">
                    {t("pricingManager.review.timingNote", "A change applies within about 1 to 2 minutes of the chosen time, not to the second. Invoices that already exist keep their prices.")}
                  </p>
                </fieldset>
              ) : null}
              {error ? (
                <p role="alert" className="text-base text-[#CF0202]" data-testid="pm-publish-error">
                  {error}
                </p>
              ) : null}
              {incomplete ? (
                <div role="alert" className="flex flex-col gap-1 rounded-lg bg-[#FDECEC] px-4 py-3 text-base text-[#8B0000]" data-testid="pm-publish-method-incomplete">
                  <p className="font-semibold">{t("pricingManager.teeth.incompleteTitle", "Fill in the prices of the new teeth pricing method before publishing. Your draft is kept.")}</p>
                  {incomplete.length ? (
                    <ul className="list-disc pl-5">
                      {incomplete.map((line) => (
                        <li key={line}>{line}</li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </div>
      )}
    </PmModal>
  )
}

/** Under a method row: offices whose old-method prices stop applying, and what publish still needs (RXN-178). */
function MethodNotes({ entry }: { entry: PmReviewEntry }) {
  const { t } = useTranslation()
  const offices = entry.old_method_price_offices ?? 0
  const blocking = entry.blocking ?? []
  return (
    <div className="mt-1 flex flex-col gap-1 text-base font-normal">
      {offices > 0 ? (
        <p className="text-gray-700" data-testid={`pm-review-method-offices-${entry.field_key}`}>
          {t("pricingManager.teeth.oldMethodOffices", "Offices with their own prices for the old method: {{count}}. Those prices stay saved but stop applying.", { count: offices })}
        </p>
      ) : null}
      {blocking.length ? (
        <div className="text-[#8B0000]" data-testid={`pm-review-blocking-${entry.field_key}`}>
          <p>{t("pricingManager.teeth.blockingTitle", "Publishing is blocked until these prices are filled in:")}</p>
          <ul className="list-disc pl-5">
            {blocking.map((b) => (
              <li key={`${b.field_key ?? "tiers"}-${b.reason}`}>
                {b.reason === "no_tiers" ? blockerReasonText(t, b.reason) : `${b.label} (${blockerReasonText(t, b.reason)})`}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  )
}
