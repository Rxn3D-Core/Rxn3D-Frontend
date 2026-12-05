/**
 * Teeth pricing method through the draft (RXN-178): the method radios, the price ranges proposed for a switch
 * to custom prices, and the texts for review, publish errors and the change log. No React, no network.
 */
import type {
  PmDraftEntryInput,
  PmDraftEntryKey,
  PmMethodIncomplete,
  PmReviewEntry,
  PmRow,
  PmTeethMethodReadonlyReason,
  PmTeethStrategy,
  PmTeethTier,
} from "@/types/pricing-manager"
import { parseMoneyInput } from "./money"

export type PmTr = (key: string, fallback: string, options?: Record<string, unknown>) => string

export const TEETH_STRATEGIES: ReadonlyArray<readonly [PmTeethStrategy, string]> = [
  ["same_per_tooth", "Same price per tooth"],
  ["first_tooth_more", "First tooth costs more"],
  ["custom_per_count", "Custom price for each count"],
]

/** Most price ranges one switch may propose (backend `MAX_PROPOSED_TIERS`). */
export const MAX_TIERS = 50

export function strategyLabel(t: PmTr, strategy: string | null | undefined): string {
  const found = TEETH_STRATEGIES.find(([id]) => id === strategy)
  return found ? t(`pricingManager.teeth.${found[0]}`, found[1]) : t("pricingManager.teeth.none", "Not priced per tooth")
}

export function readonlyReasonText(t: PmTr, reason: PmTeethMethodReadonlyReason | null | undefined): string {
  if (reason === "shared_product") {
    return t("pricingManager.teeth.reason.shared_product", "This product is shared with other labs, so its method can only be changed in Product Management.")
  }
  if (reason === "not_lab_scope") return t("pricingManager.teeth.reason.not_lab_scope", "The method is set for the whole lab. Switch to Lab Default to change it.")
  if (reason === "not_teeth_based") return t("pricingManager.teeth.reason.not_teeth_based", "This product is not priced per tooth. Turn that on in Product Management.")
  return t("pricingManager.teeth.setInPm", "The method is set in Product Management.")
}

export function methodKey(productId: number): string {
  return `teeth_method:${productId}`
}

/** The method the radios show: the pending one when the draft has a switch, else the published one. */
export function shownStrategy(record: PmRow["record"]): PmTeethStrategy | null {
  return record.teeth_strategy_draft ?? record.teeth_strategy ?? null
}

export type MethodChange =
  | { kind: "noop" }
  | { kind: "entry"; entry: PmDraftEntryInput }
  /** The published method chosen again: the pending switch is undone. */
  | { kind: "remove"; key: PmDraftEntryKey }

export function buildMethodChange(record: PmRow["record"], choice: PmTeethStrategy): MethodChange {
  if (choice === shownStrategy(record)) return { kind: "noop" }
  const key: PmDraftEntryKey = { scope_type: "lab", scope_id: 0, field_key: methodKey(record.id) }
  if (choice === record.teeth_strategy) return { kind: "remove", key }
  return { kind: "entry", entry: { kind: "method", ...key, op: "set", mode: choice, payload: null } }
}

/** `teeth_tier:P:S:G:min-max`, `n` for an open end (the backend's canonical key). */
export function tierKey(productId: number, tier: PmTeethTier): string {
  return `teeth_tier:${productId}:${tier.stage_id}:${tier.grade_id}:${tier.min_teeth}-${tier.max_teeth === null ? "n" : tier.max_teeth}`
}

/** The product's own price ranges (not the ones a pending switch proposes). */
export function hasOwnTiers(row: PmRow): boolean {
  return row.fields.some((f) => f.field_key.startsWith("teeth_tier:") && !f.proposed)
}

/** The range editor is offered when a switch to custom prices is pending (or published) and the lab has no ranges. */
export function needsRangeEditor(row: PmRow): boolean {
  return shownStrategy(row.record) === "custom_per_count" && row.record.teeth_method_editable === true && !hasOwnTiers(row)
}

export interface RangeOption {
  id: number
  name: string
}

/** Stages and grades of the product, read from its price fields (labels end with the stage or grade name). */
export function rangeOptions(row: PmRow): { stages: RangeOption[]; grades: RangeOption[] } {
  const stages = new Map<number, string>()
  const grades = new Map<number, string>()
  for (const f of row.fields) {
    const parts = f.field_key.split(":")
    const type = parts[0]
    const names = f.label.split(" · ")
    const last = f.row_label || names[names.length - 1] || ""
    if (/^stage_(price|first|addl)$/.test(type)) {
      const id = Number(parts[2])
      if (id > 0 && !stages.has(id)) stages.set(id, last)
    } else if (/^stage_grade_(price|first|addl)$/.test(type)) {
      const s = Number(parts[2])
      const g = Number(parts[3])
      if (s > 0 && !stages.has(s)) stages.set(s, names.length > 2 ? names[names.length - 2] : `#${s}`)
      if (g > 0 && !grades.has(g)) grades.set(g, last)
    } else if (/^grade_(price|first|addl)$/.test(type)) {
      const id = Number(parts[2])
      if (id > 0 && !grades.has(id)) grades.set(id, last)
    }
  }
  const list = (m: Map<number, string>) => [...m.entries()].map(([id, name]) => ({ id, name: name || `#${id}` }))
  return { stages: list(stages), grades: list(grades) }
}

/** One row of the range editor, as typed. */
export interface RangeDraftRow {
  stage_id: number
  grade_id: number
  min: string
  max: string
  price: string
}

export type RangeRowError = "min" | "max" | "price" | "overlap"

export interface RangeCheck {
  ok: boolean
  rows: Array<RangeRowError | null>
  /** `empty` (no rows) or `too_many` (over 50). */
  general: "empty" | "too_many" | null
}

const wholeNumber = (s: string) => /^\d+$/.test(s.trim())

/** min >= 1, max blank (open end) or >= min, prices valid when typed, no overlap within one stage and grade, at most 50. */
export function checkRanges(rows: RangeDraftRow[]): RangeCheck {
  const errors: Array<RangeRowError | null> = rows.map(() => null)
  if (rows.length === 0) return { ok: false, rows: errors, general: "empty" }
  if (rows.length > MAX_TIERS) return { ok: false, rows: errors, general: "too_many" }
  const spans: Array<{ i: number; group: string; min: number; max: number }> = []
  rows.forEach((r, i) => {
    if (!wholeNumber(r.min) || Number(r.min) < 1) {
      errors[i] = "min"
      return
    }
    const min = Number(r.min)
    if (r.max.trim() !== "" && (!wholeNumber(r.max) || Number(r.max) < min)) {
      errors[i] = "max"
      return
    }
    const parsed = parseMoneyInput(r.price)
    if (!parsed.ok) {
      errors[i] = "price"
      return
    }
    spans.push({ i, group: `${r.stage_id}:${r.grade_id}`, min, max: r.max.trim() === "" ? Number.POSITIVE_INFINITY : Number(r.max) })
  })
  for (let a = 0; a < spans.length; a++) {
    for (let b = a + 1; b < spans.length; b++) {
      const x = spans[a]
      const y = spans[b]
      if (x.group === y.group && x.min <= y.max && y.min <= x.max) {
        errors[x.i] ??= "overlap"
        errors[y.i] ??= "overlap"
      }
    }
  }
  return { ok: errors.every((e) => e === null), rows: errors, general: null }
}

export function toTier(r: RangeDraftRow): PmTeethTier {
  return { stage_id: r.stage_id, grade_id: r.grade_id, min_teeth: Number(r.min), max_teeth: r.max.trim() === "" ? null : Number(r.max) }
}

/** Editor rows from the pending switch: its ranges, with the prices already drafted for them. */
export function rangeRowsFromDraft(row: PmRow): RangeDraftRow[] {
  const tiers = row.record.teeth_method_draft_tiers ?? []
  return tiers.map((t) => {
    const field = row.fields.find((f) => f.field_key === tierKey(row.record.id, t))
    const value = field?.draft?.op === "set" ? field.draft.value : (field?.value ?? null)
    return { stage_id: t.stage_id, grade_id: t.grade_id, min: String(t.min_teeth), max: t.max_teeth === null ? "" : String(t.max_teeth), price: value ?? "" }
  })
}

/**
 * The entries that save the ranges: the method entry with `payload.tiers` first (so the prices may refer to
 * them), then one `teeth_tier` price per range with a typed price. Ranges left out are pruned by the backend.
 */
export function buildRangeEntries(productId: number, rows: RangeDraftRow[]): PmDraftEntryInput[] {
  const tiers = rows.map(toTier)
  const entries: PmDraftEntryInput[] = [
    { kind: "method", scope_type: "lab", scope_id: 0, field_key: methodKey(productId), op: "set", mode: "custom_per_count", payload: { tiers } },
  ]
  rows.forEach((r, i) => {
    const parsed = parseMoneyInput(r.price)
    if (parsed.ok && parsed.value !== null) {
      entries.push({ kind: "price", scope_type: "lab", scope_id: 0, field_key: tierKey(productId, tiers[i]), op: "set", value: parsed.value })
    }
  })
  return entries
}

export function blockerReasonText(t: PmTr, reason: string): string {
  if (reason === "zero") return t("pricingManager.teeth.blocker.zero", "price is 0.00")
  if (reason === "no_tiers") return t("pricingManager.teeth.blocker.no_tiers", "no price ranges yet")
  return t("pricingManager.teeth.blocker.blank", "not set")
}

/**
 * Lines for the 422 `teeth_method_incomplete` publish error: "<product>: <method> needs <labels>". Labels come
 * from the review rows' `blocking` when the key is there, else the key itself.
 */
export function incompleteLines(t: PmTr, incomplete: PmMethodIncomplete[], review: PmReviewEntry[]): string[] {
  return incomplete.map((item) => {
    const row = review.find((e) => e.kind === "method" && (e.product_id === item.product_id || e.field_key === methodKey(item.product_id)))
    const name = row?.record_name ?? t("pricingManager.teeth.productN", "Product {{id}}", { id: item.product_id })
    const labels = item.missing.map((key) => row?.blocking?.find((b) => b.field_key === key)?.label ?? key)
    if (item.no_tiers) labels.push(t("pricingManager.teeth.blocker.priceRanges", "price ranges"))
    return t("pricingManager.teeth.incompleteLine", "{{name}}: {{method}} still needs {{list}}", {
      name,
      method: strategyLabel(t, item.strategy),
      list: labels.join(", ") || t("pricingManager.teeth.blocker.prices", "prices"),
    })
  })
}

/** Error codes of a draft save that get their own wording (others show the server message). */
export function draftErrorTitle(t: PmTr, code: string | null): string | null {
  if (code === "method_shared_product") {
    return t("pricingManager.teeth.error.shared", "This product is shared with other labs, so its teeth pricing method can only be changed in Product Management.")
  }
  if (code === "field_not_editable") {
    return t("pricingManager.teeth.error.notEditable", "This price cannot be changed here: the product is not priced per tooth or is not in your lab's library.")
  }
  return null
}
