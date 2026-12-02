"use client"

import type React from "react"
import { HelpCircle } from "lucide-react"
import { useTranslation } from "react-i18next"
import { PriceInput, type PriceInputError } from "@/components/pricing-manager/price-input"
import { useSourceLabel } from "@/components/pricing-manager/field-detail"
import { fieldView } from "@/lib/pricing-manager/fields"
import { chargeUnitLabel } from "@/lib/pricing-manager/labels"
import { formatMoney } from "@/lib/pricing-manager/money"
import type { PmField, PmRow, PmScope } from "@/types/pricing-manager"

type ColKind = "price" | "first" | "addl"

interface Placed {
  field: PmField
  rowId: string
  rowLabel: string
  rowCode: string | null
  colId: string
  colKind: ColKind
  gradeName: string | null
  gradeOrder: number
}

const KIND: Record<string, ColKind> = { price: "price", first: "first", addl: "addl" }

/** Where a price field sits in the table: a row (stage, grade, add-on, ...) and a column (default, one grade, first tooth, ...). */
function place(field: PmField, recordName: string, byProduct: boolean): Omit<Placed, "gradeOrder"> {
  const [type, ...ids] = field.field_key.split(":")
  const rest = field.label.split(" · ").filter((p) => p !== recordName).slice(1)
  const stage = /^stage_(price|first|addl)$/.exec(type)
  const stageGrade = /^stage_grade_(price|first|addl)$/.exec(type)
  const grade = /^grade_(price|first|addl)$/.exec(type)
  // On a stage record every price has the same stage, so the rows are the products (ids[0]) instead.
  const rowKey = byProduct ? ids[0] : ids[1]
  const rowCode = byProduct ? null : (field.row_code ?? null)
  if (stage) {
    return { field, rowId: rowKey, rowLabel: rest[0] ?? field.label, rowCode, colId: stage[1] === "price" ? "default" : stage[1], colKind: KIND[stage[1]], gradeName: null }
  }
  if (stageGrade) {
    const suffix = stageGrade[1] === "price" ? "" : `:${stageGrade[1]}`
    return { field, rowId: rowKey, rowLabel: rest[0] ?? field.label, rowCode, colId: `g${ids[2]}${suffix}`, colKind: KIND[stageGrade[1]], gradeName: rest[1] ?? `#${ids[2]}` }
  }
  if (grade) {
    return { field, rowId: ids[1], rowLabel: rest[0] ?? field.label, rowCode: null, colId: grade[1] === "price" ? "default" : grade[1], colKind: KIND[grade[1]], gradeName: null }
  }
  return { field, rowId: field.field_key, rowLabel: field.row_label || rest.join(" · ") || field.label, rowCode: null, colId: "default", colKind: "price", gradeName: null }
}

interface FieldMatrixProps {
  row: PmRow
  scope: PmScope
  canEdit: boolean
  fields: PmField[]
  /** Heading of the price column when it is not just "Price" (implants: "Additional price"). */
  priceHeading?: string
  /** Total row ("All-stage guide") under the price columns; used for the Stages tab of a product. */
  showTotals: boolean
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
  renderFieldExtra?: (field: PmField, row: PmRow) => React.ReactNode
}

/** Rows by columns, like the prototype: stages (or grades, add-ons, ...) down the side, grades or price kinds across the top. */
export function FieldMatrix({ row, scope, canEdit, fields, showTotals, priceHeading, onCommit, onClearOverride, onUndoDraft, renderFieldExtra }: FieldMatrixProps) {
  const { t } = useTranslation()
  const sourceLabel = useSourceLabel()
  const showSource = scope.type !== "lab"

  const byProduct = row.record.pm_link !== null && typeof row.record.pm_link === "object" && String(row.record.pm_link.entity ?? "").toLowerCase() === "stage"
  const placed = fields.map((f) => place(f, row.record.name, byProduct))
  const rows: Array<{ id: string; label: string; code: string | null }> = []
  const cols: Array<{ id: string; kind: ColKind; grade: string | null }> = []
  for (const p of placed) {
    if (!rows.some((r) => r.id === p.rowId)) rows.push({ id: p.rowId, label: p.rowLabel, code: p.rowCode })
    if (!cols.some((c) => c.id === p.colId)) cols.push({ id: p.colId, kind: p.colKind, grade: p.gradeName })
  }
  // Default and tooth-kind columns first, then one group per grade in the order the API listed them.
  const gradeKeys = [...new Set(cols.filter((c) => c.grade).map((c) => c.id.replace(/:.*/, "")))]
  const order = (c: { id: string; kind: ColKind; grade: string | null }) => {
    const kindRank = c.kind === "price" ? 0 : c.kind === "first" ? 1 : 2
    return c.grade ? 10 + gradeKeys.indexOf(c.id.replace(/:.*/, "")) * 3 + kindRank : kindRank
  }
  cols.sort((a, b) => order(a) - order(b))
  const hasGradeCols = cols.some((c) => c.grade)
  const showCode = rows.some((r) => r.code)
  const showCategory = placed.some((p) => !!p.field.category)
  const categoryOf = (rowId: string) => placed.find((p) => p.rowId === rowId)?.field.category ?? ""
  const colLabel = (c: { id: string; kind: ColKind; grade: string | null }) => {
    const kind = c.kind === "first" ? t("pricingManager.matrix.first", "First tooth") : c.kind === "addl" ? t("pricingManager.matrix.addl", "Additional tooth") : null
    if (c.grade) return kind ? `${c.grade} · ${kind}` : c.grade
    if (kind) return kind
    return hasGradeCols ? t("pricingManager.matrix.default", "Default price") : (priceHeading ?? t("pricingManager.detail.price", "Price"))
  }
  const rowUnit = (rowId: string) => placed.find((p) => p.rowId === rowId && p.field.charge_unit)?.field.charge_unit ?? null
  const cell = (rowId: string, colId: string) => placed.find((p) => p.rowId === rowId && p.colId === colId)?.field ?? null
  const firstColLabel = rows.length ? (byProduct ? t("pricingManager.matrix.row.product", "Product") : t(`pricingManager.matrix.row.${fieldRowType(fields[0])}`, fieldRowName(fields[0]))) : ""
  const total = (colId: string): number =>
    rows.reduce((sum, r) => {
      const f = cell(r.id, colId)
      const v = f && f.applicable ? fieldView(f, canEdit).value : null
      return sum + (v ? Number(v) : 0)
    }, 0)

  return (
    <div className="overflow-x-auto rounded-md border border-gray-200 bg-white" data-testid={`pm-detail-table-${row.record.id}`}>
      <table className="w-full min-w-[520px] text-base">
        <thead>
          <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left text-gray-900">
            <th className="px-3 py-3 font-semibold">{firstColLabel}</th>
            {showCode ? <th className="px-3 py-3 font-semibold">{t("pricingManager.table.code", "Code")}</th> : null}
            {showCategory ? <th className="px-3 py-3 font-semibold">{t("pricingManager.matrix.category", "Main category")}</th> : null}
            {cols.map((c) => (
              <th key={c.id} className="px-3 py-3 font-semibold">
                {colLabel(c)}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} className="border-b border-[#EDEEF0] align-top hover:bg-[#EAF3FB]">
              <td className="px-3 py-3 text-base text-gray-900">
                {r.label}
                {rowUnit(r.id) ? <div className="text-base text-gray-500">{chargeUnitLabel(rowUnit(r.id))}</div> : null}
              </td>
              {showCode ? (
                <td className="px-3 py-3">{r.code ? <span className="rounded bg-gray-100 px-1.5 py-0.5 font-mono text-base text-gray-800">{r.code}</span> : "—"}</td>
              ) : null}
              {showCategory ? <td className="px-3 py-3 text-base text-gray-800">{categoryOf(r.id)}</td> : null}
              {cols.map((c) => {
                const f = cell(r.id, c.id)
                return (
                  <td key={c.id} className="px-3 py-3">
                    {f ? (
                      <div className="flex flex-col gap-1" data-testid={`pm-field-row-${f.field_key}`}>
                        <PriceInput
                          field={f}
                          scope={scope}
                          canEdit={canEdit}
                          label={`${row.record.name} · ${f.label}`}
                          onCommit={onCommit}
                          onClearOverride={onClearOverride}
                          onUndoDraft={onUndoDraft}
                        />
                        {renderFieldExtra ? renderFieldExtra(f, row) : null}
                        {showSource ? (
                          <span className="text-base text-gray-500" data-testid={`pm-field-source-${f.field_key}`}>
                            {sourceLabel(f.source)}
                          </span>
                        ) : null}
                      </div>
                    ) : (
                      <span className="text-gray-400">—</span>
                    )}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
        {showTotals && rows.length > 1 ? (
          <tfoot>
            <tr className="border-t border-gray-200 bg-[#F2F2F2] font-semibold text-gray-900">
              <td className="px-3 py-2 text-base" colSpan={1 + (showCode ? 1 : 0) + (showCategory ? 1 : 0)}>
                <span className="inline-flex items-center gap-1.5">
                  {t("pricingManager.matrix.guide", "All-stage guide")}
                  <span
                    role="img"
                    aria-label={t("pricingManager.matrix.guideHelp", "The sum of every stage price in this column. A guide only: a slip is charged for the stages it uses.")}
                    title={t("pricingManager.matrix.guideHelp", "The sum of every stage price in this column. A guide only: a slip is charged for the stages it uses.")}
                  >
                    <HelpCircle className="h-4 w-4 text-gray-500" aria-hidden="true" />
                  </span>
                </span>
              </td>
              {cols.map((c) => (
                <td key={c.id} className="px-2 py-2" data-testid={`pm-total-${c.id}`}>
                  {c.kind === "price" ? formatMoney(total(c.id).toFixed(2)) : ""}
                </td>
              ))}
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  )
}

/** First column heading from the kind of field: stages down the side, grades, add-ons, and so on. */
function fieldRowType(field: PmField | undefined): string {
  const type = field?.field_key.split(":")[0] ?? ""
  if (type.startsWith("stage")) return "stage"
  if (type.startsWith("grade")) return "grade"
  if (type === "addon_price" || type === "abutment_addon") return "addon"
  if (type === "implant_platform") return "platform"
  if (type === "implant_size") return "size"
  if (type === "material_price") return "material"
  return "item"
}
function fieldRowName(field: PmField | undefined): string {
  return { stage: "Stage", grade: "Grade", addon: "Add-on", material: "Material", platform: "Platform", size: "Size option", item: "Pricing component" }[fieldRowType(field)] ?? "Pricing component"
}
