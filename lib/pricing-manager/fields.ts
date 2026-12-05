/**
 * Pure logic for rows and fields in the Pricing Manager (RXN-162): draft overlay, effective
 * display value, edit -> draft entry, detail tab grouping. No React, no network.
 */
import type {
  PmDraftEntryInput,
  PmDraftEntryKey,
  PmField,
  PmMoney,
  PmRow,
  PmScope,
} from "@/types/pricing-manager"
import { tabSlug } from "./labels"
import { parseMoneyInput, sameMoney, type MoneyState, moneyState } from "./money"

/** `scope_id` sent to the API: 0 stands for the lab itself (design doc A2.8). */
export function scopeIdForApi(scope: PmScope): number {
  return scope.type === "lab" ? 0 : (scope.id ?? 0)
}

export function fieldKind(field: PmField): "price" | "repeat" | "required" {
  return field.kind ?? "price"
}

export function entryKeyForField(scope: PmScope, field: PmField): PmDraftEntryKey {
  return { scope_type: scope.type, scope_id: scopeIdForApi(scope), field_key: field.field_key }
}

export interface FieldView {
  /** The value to show: the draft value when a draft is set, else the server value. */
  value: PmMoney
  state: MoneyState
  /** An unpublished change sits on this field. */
  drafted: boolean
  /** The draft will remove this scope's own value (Clear Override); shown as "inherit". */
  pendingClear: boolean
  editable: boolean
}

export function fieldView(field: PmField, canEdit: boolean): FieldView {
  const draft = field.draft
  const pendingClear = !!draft && draft.op === "clear"
  // A `clear` draft may carry the value the scope inherits afterwards (group value, else Lab Default); show it when sent.
  const value =
    draft && draft.op === "set" ? (draft.value ?? null) : pendingClear ? (draft?.value ?? null) : (field.value ?? null)
  return {
    value,
    state: moneyState(value),
    drafted: !!draft,
    pendingClear,
    editable: canEdit && field.applicable && !field.readonly,
  }
}

export type EditOutcome =
  | { kind: "noop" }
  | { kind: "error"; reason: "invalid" | "negative" | "too_large" | "lab_blank" }
  | { kind: "entry"; entry: PmDraftEntryInput }
  /** The typed value equals the published one: drop the draft entry instead of adding one. */
  | { kind: "remove"; key: PmDraftEntryKey }

/**
 * Turns what the user typed into a draft action.
 *  - blank at Lab Default: refused (Lab Default has nothing to inherit; design doc C1).
 *  - blank elsewhere: Clear Override when the scope has its own value, otherwise nothing.
 *  - same as the published value while a draft exists: undo the draft entry.
 *  - "0" or "0.00": a real price, never treated as blank.
 */
export function buildPriceEdit(scope: PmScope, field: PmField, raw: string): EditOutcome {
  const parsed = parseMoneyInput(raw)
  if (!parsed.ok) return { kind: "error", reason: parsed.reason }
  const key = entryKeyForField(scope, field)
  const draft = field.draft
  const shown = fieldView(field, true)

  if (parsed.value === null) {
    if (scope.type === "lab") return shown.value === null ? { kind: "noop" } : { kind: "error", reason: "lab_blank" }
    if (draft?.op === "clear") return { kind: "noop" }
    if (draft?.op === "set") {
      // A draft that only adds an override is undone; a draft that changes a published override clears it.
      return field.own_override ? { kind: "entry", entry: { kind: "price", ...key, op: "clear" } } : { kind: "remove", key }
    }
    return field.own_override ? { kind: "entry", entry: { kind: "price", ...key, op: "clear" } } : { kind: "noop" }
  }

  // Same number as what is shown (for example "10" typed over "10.00"): nothing to do.
  if (!shown.pendingClear && sameMoney(shown.value, parsed.value)) return { kind: "noop" }
  // Back to the published override value: drop the draft instead of keeping a pointless entry.
  if (draft?.op === "set" && field.own_override && sameMoney(field.value, parsed.value)) return { kind: "remove", key }
  return { kind: "entry", entry: { kind: "price", ...key, op: "set", value: parsed.value } }
}

/** Clear Override as a draft entry. Not offered at Lab Default. */
export function buildClearOverride(scope: PmScope, field: PmField): PmDraftEntryInput | null {
  if (scope.type === "lab") return null
  return { kind: "price", ...entryKeyForField(scope, field), op: "clear" }
}

export function canClearOverride(scope: PmScope, field: PmField): boolean {
  if (scope.type === "lab") return false
  const draft = field.draft
  if (draft?.op === "clear") return false
  return field.own_override || draft?.op === "set"
}

export interface TabGroup {
  tab: string
  fields: PmField[]
}

const DEFAULT_TAB = "details"

/** Groups the price fields of a row by detail tab, in first-seen order. `required` fields are rendered with their add-on. */
export function groupFieldsByTab(fields: PmField[], hiddenTabs: readonly string[] = []): TabGroup[] {
  const groups: TabGroup[] = []
  for (const field of fields) {
    if (fieldKind(field) === "required") continue
    // Fields that do not apply (e.g. per-tooth prices on a product not priced per tooth) are not listed at all.
    if (field.applicable === false) continue
    const tab = field.tab ?? DEFAULT_TAB
    if (hiddenTabs.includes(tabSlug(tab))) continue
    let group = groups.find((g) => g.tab === tab)
    if (!group) {
      group = { tab, fields: [] }
      groups.push(group)
    }
    group.fields.push(field)
  }
  return groups
}

/** Tabs (by slug) that exist only for stage-based invoicing; hidden in the product invoice view (display only). */
export const STAGE_ONLY_TABS = ["stages"] as const

/** The one price field a row edits directly in its Effective price cell, or null when it has detail. */
export function singleEditableField(row: PmRow, hiddenTabs: readonly string[] = []): PmField | null {
  // A product priced per tooth always opens its detail: the method radios live there (RXN-178).
  if (row.record.teeth_strategy) return null
  const groups = groupFieldsByTab(row.fields, hiddenTabs)
  const all = groups.flatMap((g) => g.fields)
  return all.length === 1 ? all[0] : null
}

export function rowHasDetail(row: PmRow, hiddenTabs: readonly string[] = []): boolean {
  if (row.record.teeth_strategy) return true
  return groupFieldsByTab(row.fields, hiddenTabs).flatMap((g) => g.fields).length > 1
}

/** `required_addon:P:A` belongs with `addon_price:P:A`. */
export function requiredFieldFor(fields: PmField[], priceField: PmField): PmField | null {
  if (!priceField.field_key.startsWith("addon_price:")) return null
  const key = priceField.field_key.replace(/^addon_price:/, "required_addon:")
  return fields.find((f) => f.field_key === key && fieldKind(f) === "required") ?? null
}

/** Unpublished edits on a row (counts price, repeat and required drafts). */
export function rowDraftCount(row: PmRow): number {
  return row.fields.filter((f) => f.draft).length
}

/** Distinct source labels of the applicable price fields in a row, for the Source column. */
export function rowSourceLabel(row: PmRow, groupLabel: (name: string) => string, labels: { office: string; lab: string; mixed: string }): string {
  const seen = new Set<string>()
  for (const field of row.fields) {
    if (!field.applicable || fieldKind(field) === "required") continue
    const layer = field.source?.layer
    if (!layer) continue
    seen.add(layer === "office" ? labels.office : layer === "group" ? groupLabel(field.source?.group_name ?? "") : labels.lab)
  }
  if (seen.size === 0) return ""
  return seen.size === 1 ? [...seen][0] : labels.mixed
}

/** Replaces a field's draft overlay inside cached section rows (optimistic update). */
export function patchFieldDraft(rows: PmRow[], fieldKey: string, draft: PmField["draft"]): PmRow[] {
  return rows.map((row) =>
    row.fields.some((f) => f.field_key === fieldKey)
      ? { ...row, fields: row.fields.map((f) => (f.field_key === fieldKey ? { ...f, draft } : f)) }
      : row,
  )
}
