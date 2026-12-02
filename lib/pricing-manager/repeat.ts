/**
 * Repeat-stage rules (RXN-162 FE-4; design doc B5, storage only). A rule says what the 2nd occurrence
 * (`first`) and the 3rd and later occurrences (`later`) of a stage cost: none, a percent of the stage price, or a
 * fixed amount. Edits are draft entries (`kind: repeat`). Billing does not read these rules yet (G7), so the UI
 * never implies a billing change, and `full` is not offered (undecided); an existing `full` rule is only shown.
 */
import type { PmDraftEntryInput, PmDraftEntryKey, PmField, PmMoney, PmRepeatMode, PmScope } from "@/types/pricing-manager"
import { entryKeyForField } from "./fields"
import { parseMoneyInput, roundHalfUp, sameMoney } from "./money"

export type RepeatChoice = "inherit" | PmRepeatMode

export interface RepeatView {
  mode: PmRepeatMode | null
  value: PmMoney
  drafted: boolean
  pendingClear: boolean
  /** What the select shows: `inherit` when this scope has no rule of its own (and none drafted). */
  choice: RepeatChoice
}

/** The rule shown for a field: the draft when there is one, else the published rule. */
export function repeatView(scope: PmScope, field: PmField): RepeatView {
  const d = field.draft
  const pendingClear = d?.op === "clear"
  const mode = d && d.op === "set" ? (d.mode ?? "none") : pendingClear ? (d?.mode ?? field.mode ?? null) : (field.mode ?? null)
  const value = d && d.op === "set" ? (d.value ?? null) : pendingClear ? (d?.value ?? null) : (field.value ?? null)
  const own = scope.type === "lab" ? true : field.own_override
  const choice: RepeatChoice = pendingClear ? "inherit" : d?.op === "set" ? (mode ?? "none") : own ? (mode ?? "none") : "inherit"
  return { mode, value, drafted: !!d, pendingClear, choice }
}

export type RepeatError = "value_required" | "percent_range" | "amount_invalid" | "lab_inherit"

export type RepeatOutcome =
  | { kind: "noop" }
  | { kind: "error"; reason: RepeatError }
  | { kind: "entry"; entry: PmDraftEntryInput }
  | { kind: "remove"; key: PmDraftEntryKey }

/** Turns a chosen rule type (and the typed number) into a draft action. */
export function buildRepeatEdit(scope: PmScope, field: PmField, choice: RepeatChoice, rawValue: string): RepeatOutcome {
  const key = entryKeyForField(scope, field)
  const view = repeatView(scope, field)
  const base = { kind: "repeat" as const, ...key }

  if (choice === "inherit") {
    if (scope.type === "lab") return { kind: "error", reason: "lab_inherit" }
    if (view.pendingClear) return { kind: "noop" }
    if (field.draft?.op === "set") return field.own_override ? { kind: "entry", entry: { ...base, op: "clear" } } : { kind: "remove", key }
    return field.own_override ? { kind: "entry", entry: { ...base, op: "clear" } } : { kind: "noop" }
  }

  let value: PmMoney = null
  if (choice === "percent") {
    const cleaned = rawValue.replace(/[%\s]/g, "")
    if (cleaned === "") return { kind: "error", reason: "value_required" }
    const n = Number(cleaned)
    if (!Number.isFinite(n) || n < 0 || n > 100) return { kind: "error", reason: "percent_range" }
    value = roundHalfUp(n).toFixed(2)
  } else if (choice === "fixed") {
    const parsed = parseMoneyInput(rawValue)
    if (!parsed.ok) return { kind: "error", reason: "amount_invalid" }
    if (parsed.value === null) return { kind: "error", reason: "value_required" }
    value = parsed.value
  }

  // Same as what is shown: nothing to do. Same as the published rule while a draft exists: drop the draft.
  if (!view.pendingClear && view.mode === choice && sameMoney(view.value, value) && view.choice !== "inherit") return { kind: "noop" }
  if (field.draft?.op === "set" && field.own_override && (field.mode ?? "none") === choice && sameMoney(field.value, value)) {
    return { kind: "remove", key }
  }
  return { kind: "entry", entry: { ...base, op: "set", mode: choice, value } }
}

/** "No charge", "50% of stage price", "$20.00", "Full stage price". */
export function repeatSummary(
  t: (key: string, fallback: string, options?: Record<string, unknown>) => string,
  mode: PmRepeatMode | null,
  value: PmMoney,
): string {
  if (mode === null) return t("pricingManager.repeat.none", "No rule")
  if (mode === "none") return t("pricingManager.repeat.noCharge", "No charge")
  if (mode === "full") return t("pricingManager.repeat.full", "Full stage price")
  if (mode === "percent") {
    return value === null
      ? t("pricingManager.repeat.setPercent", "Set percentage")
      : t("pricingManager.repeat.percentOf", "{{value}}% of stage price", { value: Number(value) })
  }
  return value === null ? t("pricingManager.repeat.setAmount", "Set amount") : `$${Number(value).toFixed(2)}`
}
