"use client"

import { useEffect, useState } from "react"
import { Plus, Undo2, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { PriceInput, type PriceInputError } from "@/components/pricing-manager/price-input"
import { usePricingEdits } from "@/hooks/use-pricing-edits"
import {
  buildMethodChange,
  buildRangeEntries,
  checkRanges,
  MAX_TIERS,
  methodKey,
  needsRangeEditor,
  rangeOptions,
  rangeRowsFromDraft,
  readonlyReasonText,
  shownStrategy,
  strategyLabel,
  TEETH_STRATEGIES,
  type RangeDraftRow,
  type RangeRowError,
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
                strategy === id ? "font-medium text-gray-900" : "text-gray-500",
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

/** Price ranges for a switch to custom prices when the product has none: created when the draft is published. */
function RangeEditor({ row, saving, onSave, onCancel }: RangeEditorProps) {
  const { t } = useTranslation()
  const id = row.record.id
  const { stages, grades } = rangeOptions(row)
  const [rows, setRows] = useState<RangeDraftRow[]>(() => {
    const fromDraft = rangeRowsFromDraft(row)
    return fromDraft.length ? fromDraft : [{ stage_id: 0, grade_id: 0, min: "1", max: "", price: "" }]
  })
  const [checked, setChecked] = useState(false)
  const check = checkRanges(rows)

  const update = (i: number, patch: Partial<RangeDraftRow>) => setRows((prev) => prev.map((r, j) => (j === i ? { ...r, ...patch } : r)))
  const add = () =>
    setRows((prev) => {
      const last = prev[prev.length - 1]
      const next = last && /^\d+$/.test(last.max) ? String(Number(last.max) + 1) : ""
      return [...prev, { stage_id: last?.stage_id ?? 0, grade_id: last?.grade_id ?? 0, min: next, max: "", price: "" }]
    })
  const save = () => {
    setChecked(true)
    if (check.ok) onSave(rows)
  }

  const rowError: Record<RangeRowError, string> = {
    min: t("pricingManager.teeth.range.errorMin", "From must be a whole number of 1 or more."),
    max: t("pricingManager.teeth.range.errorMax", "To must be empty (no upper limit) or a whole number not below From."),
    price: t("pricingManager.teeth.range.errorPrice", "Enter a price such as 120.00, or leave it empty for now."),
    overlap: t("pricingManager.teeth.range.errorOverlap", "This range overlaps another range of the same stage and grade."),
  }
  const input = "h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-base focus:border-[#1162A8] focus:outline-none focus:ring-2 focus:ring-[#1162A8]/20"
  const select = "h-9 w-full rounded-md border border-gray-300 bg-white px-2 text-base"

  return (
    <div className="flex flex-col gap-3 rounded-md border border-gray-200 bg-white p-4" data-testid={`pm-teeth-range-editor-${id}`}>
      <div>
        <h4 className="text-base font-semibold text-gray-900">{t("pricingManager.teeth.range.title", "Price ranges")}</h4>
        <p className="text-base text-gray-600">
          {t(
            "pricingManager.teeth.range.body",
            "This product has no price ranges yet. Add the tooth counts it is charged by; the ranges are created when you publish. Leave To empty for no upper limit.",
          )}
        </p>
      </div>
      <div className="flex flex-col gap-3">
        {rows.map((r, i) => {
          const err = checked ? check.rows[i] : null
          return (
            <div key={i} className="flex flex-col gap-1" data-testid={`pm-teeth-range-${i}`}>
              <div className="flex flex-wrap items-end gap-2">
                {stages.length ? (
                  <label className="flex min-w-[160px] flex-1 flex-col gap-1 text-base text-gray-700">
                    {t("pricingManager.teeth.range.stage", "Stage")}
                    <select className={select} value={r.stage_id} onChange={(e) => update(i, { stage_id: Number(e.target.value) })} data-testid={`pm-teeth-range-${i}-stage`}>
                      <option value={0}>{t("pricingManager.teeth.range.anyStage", "All stages")}</option>
                      {stages.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                {grades.length ? (
                  <label className="flex min-w-[160px] flex-1 flex-col gap-1 text-base text-gray-700">
                    {t("pricingManager.teeth.range.grade", "Grade")}
                    <select className={select} value={r.grade_id} onChange={(e) => update(i, { grade_id: Number(e.target.value) })} data-testid={`pm-teeth-range-${i}-grade`}>
                      <option value={0}>{t("pricingManager.teeth.range.anyGrade", "All grades")}</option>
                      {grades.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                  </label>
                ) : null}
                <label className="flex min-w-[110px] flex-1 flex-col gap-1 text-base text-gray-700">
                  {t("pricingManager.teeth.range.from", "From (teeth)")}
                  <input className={input} inputMode="numeric" value={r.min} onChange={(e) => update(i, { min: e.target.value })} data-testid={`pm-teeth-range-${i}-min`} aria-invalid={err === "min" || err === "overlap"} />
                </label>
                <label className="flex min-w-[110px] flex-1 flex-col gap-1 text-base text-gray-700">
                  {t("pricingManager.teeth.range.to", "To (teeth)")}
                  <input
                    className={input}
                    inputMode="numeric"
                    value={r.max}
                    placeholder={t("pricingManager.teeth.range.open", "No limit")}
                    onChange={(e) => update(i, { max: e.target.value })}
                    data-testid={`pm-teeth-range-${i}-max`}
                    aria-invalid={err === "max" || err === "overlap"}
                  />
                </label>
                <label className="flex min-w-[110px] flex-1 flex-col gap-1 text-base text-gray-700">
                  {t("pricingManager.teeth.range.price", "Price")}
                  <input className={input} inputMode="decimal" value={r.price} onChange={(e) => update(i, { price: e.target.value })} data-testid={`pm-teeth-range-${i}-price`} aria-invalid={err === "price"} />
                </label>
                <button
                  type="button"
                  onClick={() => setRows((prev) => prev.filter((_, j) => j !== i))}
                  disabled={rows.length <= 1}
                  aria-label={t("pricingManager.teeth.range.remove", "Remove range {{n}}", { n: i + 1 })}
                  data-testid={`pm-teeth-range-${i}-remove`}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-md text-gray-600 hover:bg-gray-100 disabled:opacity-40"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              {err ? (
                <p role="alert" className="text-base text-[#CF0202]" data-testid={`pm-teeth-range-error-${i}`}>
                  {rowError[err]}
                </p>
              ) : null}
            </div>
          )
        })}
      </div>
      {checked && check.general === "too_many" ? (
        <p role="alert" className="text-base text-[#CF0202]">{t("pricingManager.teeth.range.tooMany", "At most {{max}} ranges.", { max: MAX_TIERS })}</p>
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" className="h-9 text-base" onClick={add} disabled={rows.length >= MAX_TIERS} data-testid="pm-teeth-range-add">
          <Plus className="mr-1 h-4 w-4" aria-hidden="true" />
          {t("pricingManager.teeth.range.add", "Add range")}
        </Button>
        <Button type="button" className="h-9 text-base" onClick={save} disabled={saving} data-testid="pm-teeth-range-save">
          {t("pricingManager.teeth.range.save", "Save ranges to draft")}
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
