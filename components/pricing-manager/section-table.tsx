"use client"

import type React from "react"
import Link from "next/link"
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronDown, ChevronUp, Eye } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Checkbox } from "@/components/ui/checkbox"
import { FieldDetail, useSourceLabel } from "@/components/pricing-manager/field-detail"
import { PriceInput, type PriceInputError } from "@/components/pricing-manager/price-input"
import { fieldKind, groupFieldsByTab, rowDraftCount, rowHasDetail, singleEditableField } from "@/lib/pricing-manager/fields"
import { formatMoney } from "@/lib/pricing-manager/money"
import { pmLinkHref } from "@/lib/pricing-manager/labels"
import type { PmField, PmRow, PmScope, PmSectionId } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

interface SectionTableProps {
  section: PmSectionId
  rows: PmRow[]
  scope: PmScope
  canEdit: boolean
  isFetching: boolean
  hiddenTabs: readonly string[]
  selected: ReadonlySet<number>
  onToggleSelected: (recordId: number) => void
  onToggleAll: (checked: boolean) => void
  expanded: ReadonlySet<number>
  onToggleExpanded: (recordId: number) => void
  detailTabs: Record<number, string>
  onDetailTab: (recordId: number, tab: string) => void
  sort: string
  onSort: (column: "name") => void
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
  renderFieldExtra?: (field: PmField, row: PmRow) => React.ReactNode
  highlightRecordId?: number | null
}

function ariaSort(sort: string, column: string): "ascending" | "descending" | "none" {
  if (sort === column) return "ascending"
  if (sort === `-${column}`) return "descending"
  return "none"
}

/** Master/detail table: one row per record; complex records expand into their nested price table. */
export function SectionTable({
  section,
  rows,
  scope,
  canEdit,
  isFetching,
  hiddenTabs,
  selected,
  onToggleSelected,
  onToggleAll,
  expanded,
  onToggleExpanded,
  detailTabs,
  onDetailTab,
  sort,
  onSort,
  onCommit,
  onClearOverride,
  onUndoDraft,
  renderFieldExtra,
  highlightRecordId,
}: SectionTableProps) {
  const { t } = useTranslation()
  const sourceLabel = useSourceLabel()
  const showSource = scope.type !== "lab"
  // The built API does not resolve categories yet (E addendum 3): hide the column when no row has one.
  const showCategory = rows.some((r) => !!r.record.category || !!r.record.subcategory)
  const columns = 3 + (showCategory ? 1 : 0) + (showSource ? 1 : 0) + (canEdit ? 1 : 0)
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.record.id))

  const sortHead = (column: "name", label: string) => {
    const state = ariaSort(sort, column)
    const Icon = state === "ascending" ? ArrowUp : state === "descending" ? ArrowDown : ArrowUpDown
    return (
      <th aria-sort={state} className="px-4 py-3 text-left font-semibold">
        <button
          type="button"
          data-testid={`pm-sort-${column}`}
          onClick={() => onSort(column)}
          className="-mx-2 inline-flex min-h-[44px] items-center gap-1.5 rounded-md px-2 text-base hover:text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
        >
          {label}
          <Icon className={cn("h-4 w-4", state === "none" ? "text-gray-300" : "text-[#1162A8]")} aria-hidden="true" />
        </button>
      </th>
    )
  }

  return (
    <div className="rounded-lg border-[1.5px] border-[#E0E0E0] bg-white" aria-busy={isFetching}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-base" data-testid="pm-table">
          <thead>
            <tr className="border-b border-[#E0E0E0] bg-gray-50 text-gray-700">
              {canEdit ? (
                <th className="w-12 px-4 py-3">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(v) => onToggleAll(v === true)}
                    aria-label={t("pricingManager.table.selectAll", "Select all rows on this page")}
                    data-testid="pm-select-all"
                    className="h-5 w-5"
                  />
                </th>
              ) : null}
              {sortHead("name", t("pricingManager.table.record", "Name"))}
              {showCategory ? <th className="px-4 py-3 text-left font-semibold">{t("pricingManager.table.category", "Category")}</th> : null}
              <th className="px-4 py-3 text-left font-semibold">{t("pricingManager.table.effectivePrice", "Effective price")}</th>
              {showSource ? <th className="px-4 py-3 text-left font-semibold">{t("pricingManager.table.source", "Source")}</th> : null}
              <th className="w-28 px-4 py-3 text-right">
                <span className="sr-only">{t("pricingManager.table.actions", "Details and Product Management link")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const id = row.record.id
              const single = singleEditableField(row, hiddenTabs)
              const detail = rowHasDetail(row, hiddenTabs)
              const isOpen = expanded.has(id)
              const drafts = rowDraftCount(row)
              const priceFields = groupFieldsByTab(row.fields, hiddenTabs).flatMap((g) => g.fields)
              const applicable = priceFields.filter((f) => f.applicable)
              const rowSource = showSource ? summarizeSource(applicable, sourceLabel, t("pricingManager.source.mixed", "Mixed")) : ""
              return (
                <RowFragment key={id}>
                  <tr
                    data-testid={`pm-row-${id}`}
                    data-highlight={highlightRecordId === id ? "true" : undefined}
                    className={cn(
                      "border-b border-[#EEEEEE] align-top transition-colors duration-200",
                      // The jumped-to row stays light yellow even under the pointer.
                      highlightRecordId === id ? "bg-[#FFFBCC] hover:bg-[#FFFBCC]" : "hover:bg-[#eaf4fd]",
                    )}
                  >
                    {canEdit ? (
                      <td className="px-4 py-3">
                        <Checkbox
                          checked={selected.has(id)}
                          onCheckedChange={() => onToggleSelected(id)}
                          aria-label={t("pricingManager.table.selectRow", "Select {{name}}", { name: row.record.name })}
                          data-testid={`pm-select-${id}`}
                          className="mt-1 h-5 w-5"
                        />
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">{row.record.name}</div>
                      {row.record.code ? <div className="text-base text-gray-600">{row.record.code}</div> : null}
                    </td>
                    {showCategory ? (
                      <td className="px-4 py-3 text-gray-800">
                        <div>{row.record.category ?? ""}</div>
                        {row.record.subcategory ? <div className="text-base text-gray-600">{row.record.subcategory}</div> : null}
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      {single ? (
                        <PriceInput
                          field={single}
                          scope={scope}
                          canEdit={canEdit}
                          label={`${row.record.name} · ${single.label}`}
                          onCommit={onCommit}
                          onClearOverride={onClearOverride}
                          onUndoDraft={onUndoDraft}
                        />
                      ) : detail ? (
                        <div className="flex flex-col gap-1">
                          <span className="text-gray-900" data-testid={`pm-summary-${id}`}>
                            {summaryText(applicable, t)}
                          </span>
                          <button
                            type="button"
                            data-testid={`pm-show-detail-${id}`}
                            aria-expanded={isOpen}
                            onClick={() => onToggleExpanded(id)}
                            className="inline-flex min-h-[32px] w-fit items-center rounded-md text-base text-[#1162A8] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                          >
                            {isOpen
                              ? t("pricingManager.table.hideDetail", "Hide pricing detail")
                              : t("pricingManager.table.showDetail", "Show pricing detail")}
                          </button>
                          {drafts > 0 ? (
                            <span className="text-base text-[#8A5200]" data-testid={`pm-row-drafts-${id}`}>
                              {t("pricingManager.table.draftCount", "Draft changes: {{count}}", { count: drafts })}
                            </span>
                          ) : null}
                        </div>
                      ) : (
                        <span className="text-base italic text-gray-500">{t("pricingManager.table.noPrices", "No prices apply")}</span>
                      )}
                    </td>
                    {showSource ? (
                      <td className="px-4 py-3 text-gray-800" data-testid={`pm-source-${id}`}>
                        {rowSource}
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        {pmLinkHref(row.record.pm_link, section) ? (
                          <Link
                            href={pmLinkHref(row.record.pm_link, section) as string}
                            data-testid={`pm-eye-${id}`}
                            aria-label={t("pricingManager.table.openInPm", "Open {{name}} in Product Management", { name: row.record.name })}
                            title={t("pricingManager.table.openInPmShort", "Open in Product Management")}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                          >
                            <Eye className="h-5 w-5" aria-hidden="true" />
                          </Link>
                        ) : null}
                        {detail ? (
                          <button
                            type="button"
                            data-testid={`pm-expand-${id}`}
                            aria-expanded={isOpen}
                            aria-label={
                              isOpen
                                ? t("pricingManager.table.collapse", "Collapse {{name}}", { name: row.record.name })
                                : t("pricingManager.table.expand", "Expand {{name}}", { name: row.record.name })
                            }
                            onClick={() => onToggleExpanded(id)}
                            className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-700 hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                          >
                            {isOpen ? <ChevronUp className="h-5 w-5" aria-hidden="true" /> : <ChevronDown className="h-5 w-5" aria-hidden="true" />}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {single && !single.applicable && single.inactive_reason ? (
                    <tr className="border-b border-[#EEEEEE] bg-gray-50">
                      <td colSpan={columns} className="px-4 py-2 text-base text-gray-700">
                        {single.inactive_reason}
                      </td>
                    </tr>
                  ) : null}
                  {detail && isOpen ? (
                    <tr className="border-b border-[#EEEEEE] bg-[#F7FAFD]" data-testid={`pm-expanded-${id}`}>
                      <td colSpan={columns} className="px-4 py-4">
                        <FieldDetail
                          row={row}
                          scope={scope}
                          canEdit={canEdit}
                          hiddenTabs={hiddenTabs}
                          activeTab={detailTabs[id]}
                          onTabChange={(tab) => onDetailTab(id, tab)}
                          onCommit={onCommit}
                          onClearOverride={onClearOverride}
                          onUndoDraft={onUndoDraft}
                          renderFieldExtra={renderFieldExtra}
                        />
                      </td>
                    </tr>
                  ) : null}
                </RowFragment>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

function RowFragment({ children }: { children: React.ReactNode }) {
  return <>{children}</>
}

function summarizeSource(fields: PmField[], label: (s: PmField["source"]) => string, mixed: string): string {
  const labels = new Set<string>()
  for (const f of fields) {
    if (fieldKind(f) === "required") continue
    const text = label(f.source)
    if (text) labels.add(text)
  }
  if (labels.size === 0) return ""
  return labels.size === 1 ? [...labels][0] : mixed
}

/** "3 prices · from $20.00" style summary for a collapsed complex record. Blank prices are not counted as $0. */
function summaryText(fields: PmField[], t: (key: string, fallback: string, opts?: Record<string, unknown>) => string): string {
  const priced = fields.filter((f) => fieldKind(f) === "price")
  const values = priced
    .map((f) => (f.draft?.op === "set" ? f.draft.value : f.draft?.op === "clear" ? null : f.value))
    .filter((v): v is string => v !== null && v !== undefined)
  if (values.length === 0) {
    return t("pricingManager.table.summaryNone", "{{count}} prices, none set", { count: priced.length })
  }
  const min = Math.min(...values.map(Number))
  return t("pricingManager.table.summaryFrom", "{{count}} prices · from {{min}}", {
    count: priced.length,
    min: formatMoney(min.toFixed(2)),
  })
}
