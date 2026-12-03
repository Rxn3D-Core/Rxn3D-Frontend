"use client"

import { useEffect, useState } from "react"
import { PlusCircle, Trash2, Undo2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { PriceInput, type PriceInputError } from "@/components/pricing-manager/price-input"
import { usePricingEdits } from "@/hooks/use-pricing-edits"
import {
  buildMethodChange,
  buildRangeEntries,
  checkRanges,
  methodKey,
  needsRangeEditor,
  rangeRowsFromDraft,
  readonlyReasonText,
  shownStrategy,
  strategyLabel,
  TEETH_STRATEGIES,
  type RangeDraftRow,
} from "@/lib/pricing-manager/teeth-method"
import type { PmField, PmFieldSource, PmRow, PmScope, PmTeethStrategy } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

/** "1 tooth", "2-3 teeth", "4+ teeth" from the tier key's last segment (`2-3`, `4-n`). */
export function tierLabel(fieldKey: string): string {
  const range = fieldKey.split(":").pop() ?? ""
  const [min, max] = range.split("-")
  if (!min) return fieldKey
  if (max === "n") return `${min}+ teeth`
  if (!max || min === max) return min === "1" ? "1 tooth" : `${min} teeth`
  return `${min}-${max} teeth`
}

/** The first number of a tier range, to keep the boxes in tooth-count order. */
function tierStart(fieldKey: string): number {
  const first = Number((fieldKey.split(":").pop() ?? "").split("-")[0])
  return Number.isFinite(first) ? first : 0
}

/** Stage or grade a tier belongs to (the label parts after the product name that are not the tooth count). */
function tierGroup(field: PmField, recordName: string): string {
  return field.label
    .split(" · ")
    .slice(1)
    .filter((p) => p !== recordName && !/^\d+(-\d+)?$/.test(p) && !/^\d+\+?$/.test(p) && !/^\d+(-\d+|\+)? (teeth|tooth)$/.test(p))
    .slice(0, 2)
    .join(" · ")
}

function singleLabel(field: PmField): string {
  const type = field.field_key.split(":")[0]
  if (type === "teeth_per_tooth") return "Price per tooth"
  if (type === "teeth_first") return "First tooth"
  if (type === "teeth_addl") return "Each additional tooth"
  return field.label
}

interface TeethPricingPanelProps {
  row: PmRow
  scope: PmScope
  canEdit: boolean
  fields: PmField[]
  sourceLabel: (source: PmFieldSource | null | undefined) => string
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
}

/**
 * Same compact look as the Product Management editor: the pricing method on top, then one small price box per
 * charge rule (1 tooth, 2 teeth, ...) in a wrapping grid instead of one table row each.
 * RXN-178: at Lab Default the method can be switched through the draft (published at publish, undone by picking
 * the published method again); a switch to custom prices with no ranges gets a range editor.
 */
export function TeethPricingPanel({ row, scope, canEdit, fields, sourceLabel, onCommit, onClearOverride, onUndoDraft }: TeethPricingPanelProps) {
  const { t } = useTranslation()
  const record = row.record
  const recordId = record.id
  const published = record.teeth_strategy ?? null
  const pending = record.teeth_strategy_draft && record.teeth_strategy_draft !== published ? record.teeth_strategy_draft : null
  const editable = canEdit && record.teeth_method_editable === true
  const edits = usePricingEdits(scope, editable)
  // The pick shows at once; it is dropped when the server's answer arrives (or the save fails).
  const [picked, setPicked] = useState<PmTeethStrategy | null>(null)
  useEffect(() => setPicked(null), [record.teeth_strategy, record.teeth_strategy_draft])
  const strategy = picked ?? shownStrategy(record)
  const showSource = scope.type !== "lab"
  const draftTiers = record.teeth_method_draft_tiers ?? []
  const rangeEditor = editable && scope.type === "lab" && picked === null && needsRangeEditor(row)
  const [editingRanges, setEditingRanges] = useState(false)

  const choose = (choice: PmTeethStrategy) => {
    if (!editable) return
    const change = buildMethodChange(record, choice)
    if (change.kind === "noop") return
    setPicked(choice)
    if (change.kind === "remove") edits.undoKey(change.key)
    else edits.saveEntries([change.entry], () => setPicked(null))
  }
  const undoSwitch = () => {
    if (!editable) return
    setPicked(published)
    edits.undoKey({ scope_type: "lab", scope_id: 0, field_key: methodKey(recordId) })
  }

  const singles = fields.filter((f) => !f.field_key.startsWith("teeth_tier:"))
  const tiers = fields.filter((f) => f.field_key.startsWith("teeth_tier:"))
  const tierGroups = new Map<string, PmField[]>()
  for (const field of tiers) {
    const group = tierGroup(field, record.name)
    tierGroups.set(group, [...(tierGroups.get(group) ?? []), field])
  }

  const cell = (field: PmField, label: string) => (
    <div key={field.field_key} data-testid={`pm-field-row-${field.field_key}`} className="flex flex-col gap-1">
      <span className="text-base text-gray-600">
        {label}
        {field.proposed ? (
          <span data-testid={`pm-teeth-proposed-${field.field_key}`} className="ml-2 rounded-full bg-[#E8F1FB] px-2 py-0.5 text-base font-medium text-[#1162a8]">
            {t("pricingManager.teeth.newRange", "New")}
          </span>
        ) : null}
      </span>
      <PriceInput
        field={field}
        scope={scope}
        canEdit={canEdit}
        label={`${record.name} · ${label}`}
        onCommit={onCommit}
        onClearOverride={onClearOverride}
        onUndoDraft={onUndoDraft}
      />
      {showSource ? (
        <span className="text-base text-gray-500" data-testid={`pm-field-source-${field.field_key}`}>
          {sourceLabel(field.source)}
        </span>
      ) : null}
    </div>
  )

  const grid = "grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6 2xl:grid-cols-8"
  const showEditor = rangeEditor && (editingRanges || draftTiers.length === 0)

  return (
    <section data-testid={`pm-detail-table-${recordId}`} className="overflow-hidden rounded-md border border-gray-200 bg-white">
      <div className="flex flex-col gap-2 border-b border-gray-200 px-4 py-3">
        <div
          role="radiogroup"
          aria-label={t("pricingManager.teeth.method", "Teeth pricing method")}
          data-testid={`pm-teeth-method-${recordId}`}
          className="flex flex-wrap items-center gap-x-6 gap-y-2"
        >
          {TEETH_STRATEGIES.map(([id, label]) => (
            <label
              key={id}
              className={cn(
                "inline-flex min-h-[36px] items-center gap-2 text-base",
                strategy === id ? "font-medium text-gray-900" : editable ? "text-gray-700 hover:text-gray-900" : "text-gray-500",
                editable ? "cursor-pointer" : "cursor-not-allowed",
              )}
            >
              <input
                type="radio"
                name={`teeth-method-${recordId}`}
                value={id}
                checked={strategy === id}
                disabled={!editable || edits.saving}
                onChange={() => choose(id)}
                data-testid={`pm-teeth-method-${recordId}-${id}`}
                className="h-4 w-4 accent-[#1162a8]"
              />
              {t(`pricingManager.teeth.${id}`, label)}
            </label>
          ))}
        </div>
        {pending && picked === null ? (
          <div className="flex flex-wrap items-center gap-3 text-base" data-testid={`pm-teeth-method-pending-${recordId}`}>
            <span className="rounded-full bg-[#FFF1D6] px-3 py-0.5 font-medium text-[#8A5200]">{t("pricingManager.teeth.pending", "Pending change")}</span>
            <span className="text-gray-700">
              {t("pricingManager.teeth.pendingBody", "Published: {{from}}. The new method applies when you publish, once its prices are filled in.", {
                from: strategyLabel(t, published),
              })}
            </span>
            {editable ? (
              <button
                type="button"
                onClick={undoSwitch}
                data-testid={`pm-teeth-method-undo-${recordId}`}
                className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2 font-medium text-[#1162a8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
              >
                <Undo2 className="h-4 w-4" aria-hidden="true" />
                {t("pricingManager.teeth.undo", "Undo")}
              </button>
            ) : null}
          </div>
        ) : null}
        {!editable ? (
          <p className="text-base text-gray-500" data-testid={`pm-teeth-method-reason-${recordId}`}>
            {canEdit ? readonlyReasonText(t, record.teeth_method_readonly_reason) : t("pricingManager.teeth.viewOnly", "You can view the method but not change it.")}
          </p>
        ) : !pending ? (
          <p className="text-base text-gray-500" data-testid={`pm-teeth-method-hint-${recordId}`}>
            {t("pricingManager.teeth.hint", "A new method is saved to the draft; prices of the current method are kept.")}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-5 bg-[#F7F7F7] p-4" data-testid={`pm-teeth-grid-${recordId}`}>
        {showEditor ? (
          <RangeEditor
            row={row}
            saving={edits.saving}
            onCancel={draftTiers.length > 0 ? () => setEditingRanges(false) : undefined}
            onSave={(rows) => {
              edits.saveEntries(buildRangeEntries(recordId, rows))
              setEditingRanges(false)
            }}
          />
        ) : null}
        {rangeEditor && !showEditor ? (
          <div>
            <Button type="button" variant="outline" className="h-9 text-base" onClick={() => setEditingRanges(true)} data-testid={`pm-teeth-range-edit-${recordId}`}>
              {t("pricingManager.teeth.editRanges", "Edit price ranges")}
            </Button>
          </div>
        ) : null}
        {singles.length ? (
          <div className={grid}>{singles.map((field) => cell(field, t(`pricingManager.teeth.rule.${field.field_key.split(":")[0]}`, singleLabel(field))))}</div>
        ) : null}
        {[...tierGroups.entries()].map(([group, groupFields]) => (
          <div key={group || "tiers"} className="flex flex-col gap-2">
            {group ? <h4 className="text-base font-semibold text-gray-900">{group}</h4> : null}
            <div className={grid}>
              {[...groupFields]
                .sort((a, b) => tierStart(a.field_key) - tierStart(b.field_key))
                .map((field) => cell(field, tierLabel(field.field_key)))}
            </div>
          </div>
        ))}
        {!showEditor && singles.length === 0 && tiers.length === 0 ? (
          <p className="text-base text-gray-600" data-testid={`pm-teeth-empty-${recordId}`}>
            {t("pricingManager.teeth.empty", "This method has no prices to set here yet.")}
          </p>
        ) : null}
      </div>
    </section>
  )
}

interface RangeEditorProps {
  row: PmRow
  saving: boolean
  onSave: (rows: RangeDraftRow[]) => void
  onCancel?: () => void
}

/** Same limit as the product form: counts 1 to 16. */
const MAX_TEETH = 16

/**
 * Price per tooth count when a switch to custom prices has no ranges yet: the same "1 tooth, 2 teeth, ..." grid as the
 * product form. Each count is saved as its own range (from = to) for all stages and grades; created when you publish.
 */
function RangeEditor({ row, saving, onSave, onCancel }: RangeEditorProps) {
  const { t } = useTranslation()
  const id = row.record.id
  const [prices, setPrices] = useState<string[]>(() => {
    const fromDraft = rangeRowsFromDraft(row).filter((r) => r.stage_id === 0 && r.grade_id === 0 && r.min === r.max)
    if (!fromDraft.length) return [""]
    const size = Math.min(MAX_TEETH, Math.max(...fromDraft.map((r) => Number(r.min))))
    return Array.from({ length: size }, (_, i) => fromDraft.find((r) => Number(r.min) === i + 1)?.price ?? "")
  })
  const [checked, setChecked] = useState(false)
  const rows: RangeDraftRow[] = prices.map((price, i) => ({ stage_id: 0, grade_id: 0, min: String(i + 1), max: String(i + 1), price }))
  const check = checkRanges(rows)

  const setPrice = (i: number, value: string) => setPrices((prev) => prev.map((p, j) => (j === i ? value : p)))
  const save = () => {
    setChecked(true)
    if (check.ok) onSave(rows)
  }
  const label = (i: number) => (i === 0 ? t("pricingManager.teeth.range.oneTooth", "1 tooth") : t("pricingManager.teeth.range.nTeeth", "{{n}} teeth", { n: i + 1 }))

  return (
    <div
      className="flex flex-col gap-3 rounded-2xl p-4"
      style={{ background: "linear-gradient(#F7F7F7, #F7F7F7) padding-box, linear-gradient(to right, #3b82f6, #a855f7) border-box", border: "1.5px solid transparent" }}
      data-testid={`pm-teeth-range-editor-${id}`}
    >
      <p className="text-base text-gray-600">
        {t("pricingManager.teeth.range.body", "This product has no price per tooth count yet. Set a price for each count; they are created when you publish.")}
      </p>
      <div className="grid grid-cols-4 gap-3 sm:grid-cols-6 lg:grid-cols-8">
        {prices.map((price, i) => {
          const err = checked ? check.rows[i] : null
          const isLast = i === prices.length - 1
          return (
            <div key={i} className="flex min-w-0 flex-col gap-1" data-testid={`pm-teeth-range-${i}`}>
              <span className="px-0.5 text-center text-sm leading-tight text-gray-500">{label(i)}</span>
              <div className="flex items-stretch gap-1">
                <div className="relative min-w-0 flex-1">
                  <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-sm font-medium text-gray-500">$</span>
                  <input
                    type="text"
                    inputMode="decimal"
                    value={price}
                    onChange={(e) => setPrice(i, e.target.value)}
                    aria-label={label(i)}
                    aria-invalid={err === "price"}
                    data-testid={`pm-teeth-range-${i}-price`}
                    className={cn(
                      "h-10 w-full min-w-0 rounded-lg border bg-white pl-6 pr-1.5 text-base focus:outline-none focus:ring-2",
                      err ? "border-[#CF0202] focus:ring-red-400" : price.trim() !== "" ? "border-[#119933] focus:ring-green-400" : "border-gray-300 focus:ring-blue-400",
                    )}
                  />
                </div>
                {isLast && prices.length > 1 ? (
                  <button
                    type="button"
                    onClick={() => setPrices((prev) => prev.slice(0, -1))}
                    aria-label={t("pricingManager.teeth.range.removeLast", "Remove the last tooth count")}
                    data-testid={`pm-teeth-range-${i}-remove`}
                    className="flex h-10 w-9 shrink-0 items-center justify-center rounded-lg border border-gray-300 bg-white text-red-600 hover:border-red-200 hover:bg-red-50"
                  >
                    <Trash2 className="h-4 w-4" aria-hidden="true" />
                  </button>
                ) : null}
              </div>
              {err ? (
                <p role="alert" className="text-sm text-[#CF0202]" data-testid={`pm-teeth-range-error-${i}`}>
                  {t("pricingManager.teeth.range.errorPrice", "Enter a price such as 120.00, or leave it empty for now.")}
                </p>
              ) : null}
            </div>
          )
        })}
        {prices.length < MAX_TEETH ? (
          <div className="flex min-w-0 flex-col justify-end gap-1">
            <span className="select-none text-sm text-transparent" aria-hidden="true">&nbsp;</span>
            <button
              type="button"
              onClick={() => setPrices((prev) => [...prev, ""])}
              title={t("pricingManager.teeth.range.add", "Add tooth count")}
              aria-label={t("pricingManager.teeth.range.add", "Add tooth count")}
              data-testid="pm-teeth-range-add"
              className="flex h-10 w-full items-center justify-center rounded-lg text-white"
              style={{ background: "linear-gradient(to right, #a855f7, #3b82f6)" }}
            >
              <PlusCircle className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        ) : null}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" className="h-9 text-base" onClick={save} disabled={saving} data-testid="pm-teeth-range-save">
          {t("pricingManager.teeth.range.save", "Save prices to draft")}
        </Button>
        {onCancel ? (
          <Button type="button" variant="secondary" className="h-9 text-base" onClick={onCancel} data-testid="pm-teeth-range-cancel">
            {t("pricingManager.teeth.range.cancel", "Cancel")}
          </Button>
        ) : null}
      </div>
    </div>
  )
}
