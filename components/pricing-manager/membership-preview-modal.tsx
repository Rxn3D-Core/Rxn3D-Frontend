"use client"

import { useEffect, useState } from "react"
import { Loader2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { useJoinPreview, useLeavePreview } from "@/hooks/use-pricing-manager"
import { PricingManagerApiError } from "@/services/pricing-manager-service"
import { amountText } from "@/lib/pricing-manager/format"
import type { PmJoinPreview, PmLeavePreview } from "@/types/pricing-manager"

export type MembershipAction =
  | { mode: "join"; groupId: number; groupName: string; officeId: number; officeName: string; fromGroupId?: number | null; fromGroupName?: string | null }
  | { mode: "leave"; groupId: number; groupName: string; officeId: number; officeName: string }

interface MembershipPreviewModalProps {
  action: MembershipAction | null
  onClose: () => void
  /** Applies the join or leave now. `replaceKeys` lists the office prices the user chose to replace (join only). */
  onConfirm: (action: MembershipAction, replaceKeys: string[]) => void
  saving: boolean
}

const label = (field: { label: string; record_name?: string | null }) =>
  field.record_name ? `${field.record_name} · ${field.label}` : field.label

/**
 * Join/Leave preview (design doc C5). Join: lists the office prices a group price would replace, how many
 * rows would be filled and how many are kept; "keep my office prices" is the default. Leave: lists the
 * group-marked rows that would be deleted and the Lab Default value each falls back to.
 * Confirming applies it at once (membership has no draft).
 */
export function MembershipPreviewModal({ action, onClose, onConfirm, saving }: MembershipPreviewModalProps) {
  const { t } = useTranslation()
  const join = useJoinPreview()
  const leave = useLeavePreview()
  const [joinData, setJoinData] = useState<PmJoinPreview | null>(null)
  const [leaveData, setLeaveData] = useState<PmLeavePreview | null>(null)
  const [error, setError] = useState<string | null>(null)
  // The built API refuses a join preview for an office that is still in another group; the move can still be staged.
  const [previewSkipped, setPreviewSkipped] = useState(false)
  const [keepOwn, setKeepOwn] = useState(true)
  const [replaceKeys, setReplaceKeys] = useState<string[]>([])

  const actionKey = action ? `${action.mode}:${action.groupId}:${action.officeId}` : null
  useEffect(() => {
    setJoinData(null)
    setLeaveData(null)
    setError(null)
    setPreviewSkipped(false)
    setKeepOwn(true)
    setReplaceKeys([])
    if (!action) return
    const fail = (e: unknown) => {
      if (e instanceof PricingManagerApiError && e.code === "office_already_in_group" && action.mode === "join" && action.fromGroupId) {
        setPreviewSkipped(true)
        return
      }
      setError(e instanceof Error ? e.message : t("pricingManager.membership.previewFailed", "Could not load the preview."))
    }
    if (action.mode === "join") {
      join.mutate(
        { groupId: action.groupId, officeId: action.officeId },
        {
          onSuccess: (data) => {
            setJoinData(data)
            setReplaceKeys(data.replace.map((r) => r.field_key))
          },
          onError: fail,
        },
      )
    } else {
      leave.mutate({ groupId: action.groupId, officeId: action.officeId }, { onSuccess: setLeaveData, onError: fail })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [actionKey])

  if (!action) return null
  const loading = action.mode === "join" ? join.isPending : leave.isPending
  const ready = action.mode === "join" ? !!joinData || previewSkipped : !!leaveData

  const confirm = () => onConfirm(action, action.mode === "join" && !keepOwn ? replaceKeys : [])

  return (
    <PmModal
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
      testId={`pm-${action.mode}-preview`}
      title={
        action.mode === "join"
          ? t("pricingManager.membership.joinTitle", "Add {{office}} to {{group}}", { office: action.officeName, group: action.groupName })
          : t("pricingManager.membership.leaveTitle", "Remove {{office}} from {{group}}", { office: action.officeName, group: action.groupName })
      }
      description={t("pricingManager.membership.nowNote", "This applies as soon as you confirm. Prices on the office change straight away.")}
      footer={
        <>
          <Button className="text-base" type="button" variant="secondary" onClick={onClose} data-testid={`pm-${action.mode}-cancel`}>
            {t("pricingManager.common.cancel", "Cancel")}
          </Button>
          <Button className="text-base" type="button" disabled={!ready || saving} onClick={confirm} data-testid={`pm-${action.mode}-confirm`}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {action.mode === "join" ? t("pricingManager.membership.confirmJoin", "Add to group") : t("pricingManager.membership.confirmLeave", "Remove from group")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {action.mode === "join" && action.fromGroupName ? (
          <p className="rounded-lg bg-[#FFF8EC] px-4 py-3 text-base text-[#6B4200]" data-testid="pm-join-move-note">
            {t("pricingManager.membership.moveNote", "An office can be in one group only. It leaves {{from}} when it joins {{to}}.", {
              from: action.fromGroupName,
              to: action.groupName,
            })}
          </p>
        ) : null}

        {previewSkipped ? (
          <p className="rounded-lg bg-[#FFF8EC] px-4 py-3 text-base text-[#6B4200]" data-testid="pm-join-preview-skipped">
            {t(
              "pricingManager.membership.previewSkipped",
              "A preview is not available while the office is still in its current group. The move keeps the office's own prices; the group's prices fill the blanks straight away.",
            )}
          </p>
        ) : null}

        {loading ? (
          <div className="flex items-center gap-2 text-base text-gray-700" data-testid={`pm-${action.mode}-loading`}>
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            {t("pricingManager.membership.loading", "Loading the preview...")}
          </div>
        ) : null}
        {error ? (
          <p role="alert" className="text-base text-[#CF0202]" data-testid={`pm-${action.mode}-error`}>
            {error}
          </p>
        ) : null}

        {joinData ? (
          <>
            <p className="text-base text-gray-800" data-testid="pm-join-summary">
              {t(
                "pricingManager.membership.joinSummary",
                "{{replaceCount}} office prices would be replaced by group prices, {{fillCount}} blank prices would be filled from the group, {{keepCount}} are kept.",
                { replaceCount: joinData.replace.length, fillCount: joinData.fill_count, keepCount: joinData.keep_count },
              )}
              {joinData.refresh_count
                ? ` ${t("pricingManager.membership.refreshCount", "{{count}} group prices would be refreshed.", { count: joinData.refresh_count })}`
                : ""}
            </p>
            {joinData.replace.length > 0 ? (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1 font-semibold text-gray-900">{t("pricingManager.membership.choose", "Office prices that conflict")}</legend>
                <label className="flex min-h-[36px] items-center gap-2 text-base text-gray-800">
                  <input
                    type="radio"
                    name="pm-join-mode"
                    checked={keepOwn}
                    onChange={() => setKeepOwn(true)}
                    data-testid="pm-join-keep"
                    className="h-5 w-5 accent-[#1162A8]"
                  />
                  {t("pricingManager.membership.keepOwn", "Keep my office prices (recommended)")}
                </label>
                <label className="flex min-h-[36px] items-center gap-2 text-base text-gray-800">
                  <input
                    type="radio"
                    name="pm-join-mode"
                    checked={!keepOwn}
                    onChange={() => setKeepOwn(false)}
                    data-testid="pm-join-replace"
                    className="h-5 w-5 accent-[#1162A8]"
                  />
                  {t("pricingManager.membership.replace", "Replace the selected office prices with the group prices")}
                </label>
                <div className="overflow-x-auto rounded-lg border border-gray-200">
                  <table className="w-full min-w-[520px] text-base" data-testid="pm-join-table">
                    <thead>
                      <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left">
                        {!keepOwn ? <th className="w-12 px-4 py-2"><span className="sr-only">{t("pricingManager.membership.select", "Replace")}</span></th> : null}
                        <th className="px-4 py-2 font-semibold">{t("pricingManager.bulk.field", "Field")}</th>
                        <th className="px-4 py-2 font-semibold">{t("pricingManager.membership.officePrice", "Office price")}</th>
                        <th className="px-4 py-2 font-semibold">{t("pricingManager.membership.groupPrice", "Group price")}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {joinData.replace.map((row) => (
                        <tr key={row.field_key} data-testid={`pm-join-row-${row.field_key}`} className="border-b border-[#EDEEF0] last:border-0">
                          {!keepOwn ? (
                            <td className="px-4 py-2">
                              <Checkbox
                                checked={replaceKeys.includes(row.field_key)}
                                onCheckedChange={(v) =>
                                  setReplaceKeys((prev) => (v === true ? [...prev, row.field_key] : prev.filter((k) => k !== row.field_key)))
                                }
                                aria-label={t("pricingManager.membership.replaceRow", "Replace {{name}}", { name: label(row) })}
                                data-testid={`pm-join-check-${row.field_key}`}
                                className="h-5 w-5"
                              />
                            </td>
                          ) : null}
                          <td className="px-4 py-2">{label(row)}</td>
                          <td className="px-4 py-2 tabular-nums">{amountText(t, row.office_value, row.office_mode)}</td>
                          <td className="px-4 py-2 font-medium tabular-nums">{amountText(t, row.group_value, row.group_mode)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </fieldset>
            ) : null}
          </>
        ) : null}

        {leaveData ? (
          <>
            <p className="text-base text-gray-800" data-testid="pm-leave-summary">
              {t("pricingManager.membership.leaveSummary", "{{count}} group prices on this office would be removed. The office then uses the Lab Default price.", {
                count: leaveData.delete.length,
              })}
            </p>
            {leaveData.delete.length > 0 ? (
              <div className="overflow-x-auto rounded-lg border border-gray-200">
                <table className="w-full min-w-[520px] text-base" data-testid="pm-leave-table">
                  <thead>
                    <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left">
                      <th className="px-4 py-2 font-semibold">{t("pricingManager.bulk.field", "Field")}</th>
                      <th className="px-4 py-2 font-semibold">{t("pricingManager.membership.fromGroup", "Price from the group")}</th>
                      <th className="px-4 py-2 font-semibold">{t("pricingManager.membership.fallback", "Lab Default after leaving")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaveData.delete.map((row) => (
                      <tr key={row.field_key} data-testid={`pm-leave-row-${row.field_key}`} className="border-b border-[#EDEEF0] last:border-0">
                        <td className="px-4 py-2">{label(row)}</td>
                        <td className="px-4 py-2 tabular-nums">{amountText(t, row.office_value, row.office_mode)}</td>
                        <td className="px-4 py-2 font-medium tabular-nums">{amountText(t, row.fallback_value)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            <p className="text-base text-gray-600">
              {t("pricingManager.membership.leaveKeep", "Prices set for this office alone are kept.")}
              {leaveData.keep_count ? ` (${leaveData.keep_count})` : ""}
            </p>
          </>
        ) : null}
      </div>
    </PmModal>
  )
}
