"use client"

import { useEffect, useMemo, useState } from "react"
import { Loader2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { useBulkAdjust } from "@/hooks/use-pricing-manager"
import { useToast } from "@/hooks/use-toast"
import { fieldKind, groupFieldsByTab } from "@/lib/pricing-manager/fields"
import { humanizeId, priceTypeOf, tabSlug } from "@/lib/pricing-manager/labels"
import { formatMoney, parseMoneyInput } from "@/lib/pricing-manager/money"
import type { PmBulkAdjustResult, PmBulkAdjustType, PmRow, PmScope, PmSectionId } from "@/types/pricing-manager"

interface BulkAdjustModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  section: PmSectionId
  scope: PmScope
  /** The rows the user ticked. */
  rows: PmRow[]
  hiddenTabs: readonly string[]
  onApplied: () => void
}

/**
 * Bulk Adjust: pick records and price components, preview each field's before/after, then add the
 * adjustment to the draft. Blank, inactive and non-applicable fields are skipped by the server.
 * The preview never writes; "Add to draft" repeats the same request with `preview: false`.
 */
export function BulkAdjustModal({ open, onOpenChange, section, scope, rows, hiddenTabs, onApplied }: BulkAdjustModalProps) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const adjust = useBulkAdjust()

  // Price types (`stage_price`, `addon_price`, ...) of the fields that apply in the ticked rows, even when a row is collapsed.
  const components = useMemo(() => {
    const types = new Set<string>()
    for (const row of rows) {
      const fields = groupFieldsByTab(row.fields.filter((f) => fieldKind(f) === "price"), hiddenTabs).flatMap((g) => g.fields)
      for (const f of fields) types.add(priceTypeOf(f.field_key))
    }
    return [...types]
  }, [rows, hiddenTabs])

  const [chosen, setChosen] = useState<string[]>([])
  const [type, setType] = useState<PmBulkAdjustType>("percent")
  const [value, setValue] = useState("")
  const [result, setResult] = useState<PmBulkAdjustResult | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (open) {
      setChosen(components)
      setResult(null)
      setError(null)
    }
  }, [open, components])

  const parsed = parseMoneyInput(value)
  const valueOk = parsed.ok && parsed.value !== null
  // "percent" may be negative to reduce prices, so it is parsed separately from money.
  const percentNumber = Number(value.replace(/[%\s]/g, ""))
  const percentOk = value.trim() !== "" && Number.isFinite(percentNumber) && percentNumber >= -100 && percentNumber <= 1000
  const amountOk = type === "percent" ? percentOk : valueOk
  const canRun = rows.length > 0 && chosen.length > 0 && amountOk

  const body = (preview: boolean) => ({
    preview,
    section,
    scope,
    selection: { record_ids: rows.map((r) => r.record.id), components: chosen },
    adjust: {
      type,
      value: type === "percent" ? String(percentNumber) : (parsed.ok && parsed.value ? parsed.value : "0"),
      rounding: "half_up" as const,
    },
  })

  const runPreview = () => {
    setError(null)
    adjust.mutate(body(true), {
      onSuccess: (data) => setResult(data),
      onError: (e) => setError(e instanceof Error ? e.message : t("pricingManager.bulk.previewFailed", "Could not preview the adjustment.")),
    })
  }

  const apply = () => {
    adjust.mutate(body(false), {
      onSuccess: () => {
        toast({ title: t("pricingManager.bulk.added", "Adjustment added to the draft"), description: t("pricingManager.bulk.addedBody", "Nothing is published until you apply the changes.") })
        onApplied()
        onOpenChange(false)
      },
      onError: (e) => setError(e instanceof Error ? e.message : t("pricingManager.bulk.applyFailed", "Could not add the adjustment.")),
    })
  }

  const scopeText =
    scope.type === "lab"
      ? t("pricingManager.scope.labDefault", "Lab Default")
      : scope.type === "group"
        ? t("pricingManager.scope.group", "Group")
        : t("pricingManager.scope.office", "Individual Connection")

  return (
    <PmModal
      open={open}
      onOpenChange={onOpenChange}
      testId="pm-bulk-modal"
      title={t("pricingManager.bulk.title", "Bulk Adjust")}
      description={t("pricingManager.bulk.description", "Adjust {{count}} selected records in {{scope}}. Blank, inactive and non-applicable fields are skipped.", {
        count: rows.length,
        scope: scopeText,
      })}
      footer={
        <>
          <Button className="text-base" type="button" variant="secondary" onClick={() => onOpenChange(false)} data-testid="pm-bulk-cancel">
            {t("pricingManager.common.cancel", "Cancel")}
          </Button>
          <Button className="text-base" type="button" variant="outline" disabled={!canRun || adjust.isPending} onClick={runPreview} data-testid="pm-bulk-preview">
            {adjust.isPending && !result ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" /> : null}
            {t("pricingManager.bulk.preview", "Preview")}
          </Button>
          <Button
            type="button"
            disabled={!result || result.fields.length === 0 || adjust.isPending}
            onClick={apply}
            data-testid="pm-bulk-apply"
          >
            {t("pricingManager.bulk.addToDraft", "Add to draft")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5">
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold text-gray-900">{t("pricingManager.bulk.components", "Price components")}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            {components.map((tab) => (
              <label key={tab} className="flex min-h-[44px] items-center gap-2 text-base text-gray-800">
                <Checkbox
                  checked={chosen.includes(tab)}
                  onCheckedChange={(v) => {
                    setResult(null)
                    setChosen((prev) => (v === true ? [...prev, tab] : prev.filter((x) => x !== tab)))
                  }}
                  data-testid={`pm-bulk-component-${tabSlug(tab)}`}
                  className="h-5 w-5"
                />
                {t(`pricingManager.priceTypes.${tab}`, humanizeId(tab))}
              </label>
            ))}
          </div>
        </fieldset>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1 font-semibold text-gray-900">{t("pricingManager.bulk.how", "Adjustment")}</legend>
          <div className="flex flex-wrap gap-x-5 gap-y-2" role="radiogroup">
            {(
              [
                ["percent", t("pricingManager.bulk.percent", "Change by percent")],
                ["amount", t("pricingManager.bulk.amount", "Add or subtract an amount")],
                ["set", t("pricingManager.bulk.set", "Set to an amount")],
              ] as const
            ).map(([id, label]) => (
              <label key={id} className="flex min-h-[44px] items-center gap-2 text-base text-gray-800">
                <input
                  type="radio"
                  name="pm-bulk-type"
                  checked={type === id}
                  onChange={() => {
                    setType(id)
                    setResult(null)
                  }}
                  data-testid={`pm-bulk-type-${id}`}
                  className="h-5 w-5 accent-[#1162A8]"
                />
                {label}
              </label>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-base text-gray-800">
            {type === "percent" ? t("pricingManager.bulk.valuePercent", "Percent (for example 5 or -10)") : t("pricingManager.bulk.valueAmount", "Amount (for example 2.50)")}
            <input
              type="text"
              inputMode="decimal"
              value={value}
              onChange={(e) => {
                setValue(e.target.value)
                setResult(null)
              }}
              data-testid="pm-bulk-value"
              className="h-11 w-40 rounded-lg border-[1.5px] border-[#E0E0E0] px-3 text-base focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]"
            />
          </label>
          <p className="text-base text-gray-600">{t("pricingManager.bulk.rounding", "Results are rounded half up to two decimals.")}</p>
        </fieldset>

        {error ? (
          <p role="alert" className="text-base text-[#CF0202]" data-testid="pm-bulk-error">
            {error}
          </p>
        ) : null}

        {result ? (
          <div className="flex flex-col gap-3" data-testid="pm-bulk-result">
            <h3 className="font-semibold text-gray-900">
              {t("pricingManager.bulk.resultTitle", "{{count}} fields will change", { count: result.fields.length })}
            </h3>
            {result.fields.length ? (
              <div className="overflow-x-auto rounded-lg border-[1.5px] border-[#E0E0E0]">
                <table className="w-full min-w-[520px] text-base">
                  <thead>
                    <tr className="border-b border-[#E0E0E0] bg-gray-50 text-left">
                      <th className="px-4 py-2 font-semibold">{t("pricingManager.bulk.field", "Field")}</th>
                      <th className="px-4 py-2 font-semibold">{t("pricingManager.bulk.before", "Before")}</th>
                      <th className="px-4 py-2 font-semibold">{t("pricingManager.bulk.after", "After")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.fields.map((f) => (
                      <tr key={f.field_key} className="border-b border-[#EEEEEE] last:border-0" data-testid={`pm-bulk-field-${f.field_key}`}>
                        <td className="px-4 py-2">
                          {f.record_name ? <span className="text-gray-600">{f.record_name} · </span> : null}
                          {f.label ?? f.field_key}
                        </td>
                        <td className="px-4 py-2 tabular-nums">{formatMoney(f.before) || t("pricingManager.price.notSet", "Not set")}</td>
                        <td className="px-4 py-2 font-medium tabular-nums">{formatMoney(f.after) || t("pricingManager.price.notSet", "Not set")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : null}
            {result.skipped.length ? (
              <p className="text-base text-gray-700" data-testid="pm-bulk-skipped">
                {t("pricingManager.bulk.skipped", "{{count}} fields were skipped (blank, inactive or not applicable).", { count: result.skipped.length })}
              </p>
            ) : null}
          </div>
        ) : null}
      </div>
    </PmModal>
  )
}
