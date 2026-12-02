"use client"

import type React from "react"
import { useTranslation } from "react-i18next"
import { PriceInput, type PriceInputError } from "@/components/pricing-manager/price-input"
import { groupFieldsByTab } from "@/lib/pricing-manager/fields"
import { chargeUnitLabel, tabFallbackLabel, tabSlug } from "@/lib/pricing-manager/labels"
import type { PmField, PmFieldSource, PmRow, PmScope } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

export function useTabLabel() {
  const { t } = useTranslation()
  return (tab: string) => t(`pricingManager.tabs.${tabSlug(tab)}`, tabFallbackLabel(tab))
}

/** "Lab Default", "Group: Preferred Partners" or "Office override". Empty at Lab Default (no Source column there). */
export function useSourceLabel() {
  const { t } = useTranslation()
  return (source: PmFieldSource | null | undefined): string => {
    if (!source) return ""
    if (source.layer === "office") return t("pricingManager.source.office", "Office override")
    if (source.layer === "group") {
      return source.group_name
        ? t("pricingManager.source.groupNamed", "Group: {{name}}", { name: source.group_name })
        : t("pricingManager.source.group", "Group")
    }
    return t("pricingManager.source.labDefault", "Lab Default")
  }
}

interface FieldDetailProps {
  row: PmRow
  scope: PmScope
  canEdit: boolean
  hiddenTabs: readonly string[]
  activeTab: string | undefined
  onTabChange: (tab: string) => void
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
  /** Extra content next to a price (the required add-on checkbox in Individual Connections, FE-2). */
  renderFieldExtra?: (field: PmField, row: PmRow) => React.ReactNode
}

/** The expandable pricing detail of one record: only the tabs and fields that apply, never an empty matrix. */
export function FieldDetail({
  row,
  scope,
  canEdit,
  hiddenTabs,
  activeTab,
  onTabChange,
  onCommit,
  onClearOverride,
  onUndoDraft,
  renderFieldExtra,
}: FieldDetailProps) {
  const { t } = useTranslation()
  const tabLabel = useTabLabel()
  const sourceLabel = useSourceLabel()
  const groups = groupFieldsByTab(row.fields, hiddenTabs)
  const showSource = scope.type !== "lab"
  const current = groups.find((g) => g.tab === activeTab) ?? groups[0]
  if (!current) return null
  const recordId = row.record.id

  return (
    <div className="flex flex-col gap-3" data-testid={`pm-detail-${recordId}`}>
      {groups.length > 1 ? (
        <div role="tablist" aria-label={t("pricingManager.detail.tabs", "Pricing detail tabs")} className="flex flex-wrap gap-2">
          {groups.map((group) => {
            const selected = group.tab === current.tab
            const drafts = group.fields.filter((f) => f.draft).length
            return (
              <button
                key={group.tab}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`pm-detail-tab-${recordId}-${tabSlug(group.tab)}`}
                onClick={() => onTabChange(group.tab)}
                className={cn(
                  "inline-flex min-h-[44px] items-center gap-2 rounded-lg border-[1.5px] px-4 text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                  selected ? "border-[#1162A8] bg-[#dfeefb] text-[#1162A8]" : "border-[#E0E0E0] bg-white text-gray-700 hover:bg-[#f0f7fd]",
                )}
              >
                {tabLabel(group.tab)}
                {drafts > 0 ? <span className="h-2.5 w-2.5 rounded-full bg-[#FF9900]" aria-label={t("pricingManager.price.draft", "Draft")} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}

      <div className="overflow-x-auto rounded-lg border-[1.5px] border-[#E0E0E0] bg-white">
        <table className="w-full min-w-[640px] text-base" data-testid={`pm-detail-table-${recordId}`}>
          <thead>
            <tr className="border-b border-[#E0E0E0] bg-gray-50 text-left text-base text-gray-700">
              <th className="px-4 py-3 font-semibold">{t("pricingManager.detail.component", "Pricing component")}</th>
              <th className="px-4 py-3 font-semibold">{t("pricingManager.detail.price", "Price")}</th>
              {showSource ? <th className="px-4 py-3 font-semibold">{t("pricingManager.table.source", "Source")}</th> : null}
              <th className="px-4 py-3 font-semibold">{t("pricingManager.detail.status", "Status")}</th>
            </tr>
          </thead>
          <tbody>
            {current.fields.map((field) => (
              <tr
                key={field.field_key}
                data-testid={`pm-field-row-${field.field_key}`}
                className={cn("border-b border-[#EEEEEE] align-top last:border-0 hover:bg-[#eaf4fd]", !field.applicable && "bg-gray-50")}
              >
                <td className="px-4 py-3">
                  <div className="font-medium text-gray-900">{field.label}</div>
                  {field.charge_unit ? <div className="text-base text-gray-600">{chargeUnitLabel(field.charge_unit)}</div> : null}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-col gap-2">
                    <PriceInput
                      field={field}
                      scope={scope}
                      canEdit={canEdit}
                      label={`${row.record.name} · ${field.label}`}
                      onCommit={onCommit}
                      onClearOverride={onClearOverride}
                      onUndoDraft={onUndoDraft}
                    />
                    {renderFieldExtra ? renderFieldExtra(field, row) : null}
                  </div>
                </td>
                {showSource ? (
                  <td className="px-4 py-3 text-gray-800" data-testid={`pm-field-source-${field.field_key}`}>
                    {field.applicable ? sourceLabel(field.source) : ""}
                  </td>
                ) : null}
                <td className="px-4 py-3 text-gray-700">
                  {field.applicable
                    ? field.readonly
                      ? t("pricingManager.detail.readonly", "Read-only")
                      : t("pricingManager.detail.current", "Current")
                    : (field.inactive_reason ?? t("pricingManager.detail.inactive", "Not applicable"))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
