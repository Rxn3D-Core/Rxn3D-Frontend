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

/** The field that is the record's own base price, per section (Product Management keeps one price on the record itself). */
const BASE_PREFIX: Partial<Record<PmSectionId, string>> = {
  addons: "addon_base:",
  stages: "stage_base:",
  materials: "material_base:",
  advanced_fields: "adv_field:",
}

const RECORD_LABEL: Record<PmSectionId, string> = {
  products: "Product",
  addons: "Add-on",
  stages: "Stage",
  repeat_stages: "Stage",
  materials: "Material",
  abutments: "Abutment type",
  implants: "Implant system",
  advanced_fields: "Advanced field",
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
  const showStageType = section === "products"
  const basePrefix = BASE_PREFIX[section]
  const showBase = !!basePrefix
  // Category data exists for products and add-ons only; stages, materials, abutments, implants and advanced fields have none.
  const showCategory = section === "products" || section === "addons"
  // Prototype columns: Name, eye, Category / System, Code / Options, Stage type (products), Effective price, Source, expand.
  const columns = 5 + (showCategory ? 1 : 0) + (showBase ? 1 : 0) + (showStageType ? 1 : 0) + (showSource ? 1 : 0) + (canEdit ? 1 : 0)
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.record.id))

  const sortHead = (column: "name", label: string) => {
    const state = ariaSort(sort, column)
    const Icon = state === "ascending" ? ArrowUp : state === "descending" ? ArrowDown : ArrowUpDown
    return (
      <th aria-sort={state} className="px-3 py-3 text-left font-semibold">
        <button
          type="button"
          data-testid={`pm-sort-${column}`}
          onClick={() => onSort(column)}
          className="-mx-1 inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-1 text-base hover:text-[#1162a8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
        >
          {label}
          <Icon className={cn("h-4 w-4", state === "none" ? "text-gray-300" : "text-[#1162A8]")} aria-hidden="true" />
        </button>
      </th>
    )
  }

  return (
    <div className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm" aria-busy={isFetching}>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[680px] text-base" data-testid="pm-table">
          <thead>
            <tr className="border-b border-gray-200 bg-[#F2F2F2] text-gray-900">
              {canEdit ? (
                <th className="w-10 py-3 pl-4">
                  <Checkbox
                    checked={allSelected}
                    onCheckedChange={(v) => onToggleAll(v === true)}
                    aria-label={t("pricingManager.table.selectAll", "Select all rows on this page")}
                    data-testid="pm-select-all"
                    className="h-4 w-4 border-gray-300 data-[state=checked]:border-[#1162a8] data-[state=checked]:bg-[#1162a8]"
                  />
                </th>
              ) : null}
              {sortHead("name", t(`pricingManager.table.record.${section}`, RECORD_LABEL[section]))}
              <th className="w-8 px-1 py-3">
                <span className="sr-only">{t("pricingManager.table.openInPmShort", "Open in Product Management")}</span>
              </th>
              {showCategory ? <th className="px-3 py-3 text-left font-semibold">{t("pricingManager.table.category", "Category / System")}</th> : null}
              <th className="px-3 py-3 text-left font-semibold">{t("pricingManager.table.code", "Code")}</th>
              {showStageType ? <th className="px-3 py-3 text-left font-semibold">{t("pricingManager.table.stageType", "Stage type")}</th> : null}
              {showBase ? <th className="px-3 py-3 text-left font-semibold">{t("pricingManager.table.basePrice", "Base price")}</th> : null}
              <th className="px-3 py-3 text-left font-semibold">
                {showBase ? t("pricingManager.table.linkedPrices", "Linked prices") : t("pricingManager.table.effectivePrice", "Effective price")}
              </th>
              {showSource ? <th className="px-3 py-3 text-left font-semibold">{t("pricingManager.table.source", "Source")}</th> : null}
              <th className="w-20 px-3 py-3 text-right">
                <span className="sr-only">{t("pricingManager.table.actions", "Details and Product Management link")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((fullRow) => {
              const id = fullRow.record.id
              // The base price has its own column; everything else stays in the pricing detail.
              const baseField = basePrefix ? (fullRow.fields.find((f) => f.field_key.startsWith(basePrefix)) ?? null) : null
              const row: PmRow = baseField ? { ...fullRow, fields: fullRow.fields.filter((f) => f !== baseField) } : fullRow
              // Abutments and implants always open into their own panel (tabs for the pricing modes), even with one price.
              const single = section === "abutments" || section === "implants" ? null : singleEditableField(row, hiddenTabs)
              const detail = section === "abutments" || section === "implants" ? true : rowHasDetail(row, hiddenTabs)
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
                      "border-b border-[#EDEEF0] align-top transition-colors duration-200",
                      // The jumped-to row stays light yellow even under the pointer.
                      highlightRecordId === id ? "bg-[#FFFBCC] hover:bg-[#FFFBCC]" : "hover:bg-[#EAF3FB]",
                    )}
                  >
                    {canEdit ? (
                      <td className="px-3 py-3">
                        <Checkbox
                          checked={selected.has(id)}
                          onCheckedChange={() => onToggleSelected(id)}
                          aria-label={t("pricingManager.table.selectRow", "Select {{name}}", { name: row.record.name })}
                          data-testid={`pm-select-${id}`}
                          className="mt-0.5 h-4 w-4 border-gray-300 data-[state=checked]:border-[#1162a8] data-[state=checked]:bg-[#1162a8]"
                        />
                      </td>
                    ) : null}
                    <td className="px-3 py-3">
                      <div className="text-base font-medium text-gray-900">{row.record.name}</div>
                    </td>
                    <td className="px-1 py-3">
                      {pmLinkHref(row.record.pm_link, section, row.record.name) ? (
                        <Link
                          href={pmLinkHref(row.record.pm_link, section, row.record.name) as string}
                          data-testid={`pm-eye-${id}`}
                          aria-label={t("pricingManager.table.openInPm", "Open {{name}} in Product Management", { name: row.record.name })}
                          title={t("pricingManager.table.openInPmShort", "Open in Product Management")}
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#1162a8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                        >
                          <Eye className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </td>
                    {showCategory ? (
                      <td className="px-3 py-3 text-gray-800">
                        {row.record.category || row.record.subcategory
                          ? [row.record.category, row.record.subcategory].filter(Boolean).join(" → ")
                          : "—"}
                      </td>
                    ) : null}
                    <td className="px-3 py-3">
                      {row.record.code ? <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-base text-gray-800">{row.record.code}</span> : "—"}
                    </td>
                    {showStageType ? (
                      <td className="px-3 py-3">
                        <span
                          className={cn(
                            "inline-block whitespace-nowrap rounded-md border px-2 py-0.5 text-base",
                            row.record.stage_type === "Multi-stage" ? "border-[#d9c8f0] bg-[#f3ecfb] text-[#6b3fa0]" : "border-[#e0e0e0] bg-gray-100 text-gray-700",
                          )}
                        >
                          {row.record.stage_type || "Not specified"}
                        </span>
                      </td>
                    ) : null}
                    {showBase ? (
                      <td className="px-3 py-3" data-testid={`pm-base-${id}`}>
                        {baseField && baseField.applicable ? (
                          <PriceInput
                            field={baseField}
                            scope={scope}
                            canEdit={canEdit}
                            label={`${row.record.name} · ${baseField.label}`}
                            onCommit={onCommit}
                            onClearOverride={onClearOverride}
                            onUndoDraft={onUndoDraft}
                          />
                        ) : (
                          <span className="text-base text-gray-500" title={baseField?.inactive_reason ?? undefined}>
                            {baseField?.inactive_reason ?? "—"}
                          </span>
                        )}
                      </td>
                    ) : null}
                    <td className="px-3 py-3">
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
                          <span className="text-base text-gray-900" data-testid={`pm-summary-${id}`}>
                            {summaryText(applicable, t)}
                          </span>
                          <button
                            type="button"
                            data-testid={`pm-show-detail-${id}`}
                            aria-expanded={isOpen}
                            onClick={() => onToggleExpanded(id)}
                            className="inline-flex min-h-[28px] w-fit items-center rounded-md text-base text-[#1162a8] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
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
                        <span className="text-base italic text-gray-500">{showBase ? "—" : t("pricingManager.table.noPrices", "No prices apply")}</span>
                      )}
                    </td>
                    {showSource ? (
                      <td className="px-3 py-3 text-gray-800" data-testid={`pm-source-${id}`}>
                        {rowSource}
                      </td>
                    ) : null}
                    <td className="px-3 py-3">
                      <div className="flex items-center justify-end gap-1">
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
                            className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-700 hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                          >
                            {isOpen ? <ChevronUp className="h-4 w-4" aria-hidden="true" /> : <ChevronDown className="h-4 w-4" aria-hidden="true" />}
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                  {single && !single.applicable && single.inactive_reason ? (
                    <tr className="border-b border-[#EDEEF0] bg-gray-50">
                      <td colSpan={columns} className="px-4 py-2 text-base text-gray-700">
                        {single.inactive_reason}
                      </td>
                    </tr>
                  ) : null}
                  {detail && isOpen ? (
                    <tr className="border-b border-[#EDEEF0] bg-[#F5F9FD]" data-testid={`pm-expanded-${id}`}>
                      <td colSpan={columns} className="border-l-4 border-l-[#1162a8] px-5 py-4">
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
