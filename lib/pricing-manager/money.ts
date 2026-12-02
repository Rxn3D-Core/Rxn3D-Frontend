/**
 * Money helpers for the Pricing Manager (RXN-162). Blank (null) and "0.00" are different:
 * blank inherits the next price, an explicit 0.00 is a real price.
 */
import type { PmMoney } from "@/types/pricing-manager"

export const MAX_PRICE = 99_999_999.99

export type MoneyParse =
  | { ok: true; value: PmMoney }
  | { ok: false; reason: "invalid" | "negative" | "too_large" }

/** Half-up to two decimals, away from floating point noise (1.005 -> 1.01). */
export function roundHalfUp(n: number): number {
  const sign = n < 0 ? -1 : 1
  return (sign * Math.round(Number((Math.abs(n) * 100).toPrecision(15)))) / 100
}

/** Normalizes a number or numeric string to "12.50"; anything else (including "") is null. */
export function normalizeMoney(value: string | number | null | undefined): PmMoney {
  if (value === null || value === undefined) return null
  if (typeof value === "string" && value.trim() === "") return null
  const n = Number(value)
  if (!Number.isFinite(n)) return null
  return roundHalfUp(n).toFixed(2)
}

/** Parses what a user typed. Empty input is a valid blank (null). Accepts "$", spaces and thousands commas. */
export function parseMoneyInput(raw: string): MoneyParse {
  const cleaned = raw.replace(/[$,\s]/g, "")
  if (cleaned === "") return { ok: true, value: null }
  if (!/^-?\d*\.?\d*$/.test(cleaned) || cleaned === "-" || cleaned === "." || cleaned === "-.") {
    return { ok: false, reason: "invalid" }
  }
  const n = Number(cleaned)
  if (!Number.isFinite(n)) return { ok: false, reason: "invalid" }
  if (n < 0) return { ok: false, reason: "negative" }
  if (n > MAX_PRICE) return { ok: false, reason: "too_large" }
  return { ok: true, value: roundHalfUp(n).toFixed(2) }
}

/** "$12.50", or "" for blank. Callers decide what a blank looks like. */
export function formatMoney(value: PmMoney | undefined): string {
  if (value === null || value === undefined) return ""
  const n = Number(value)
  if (!Number.isFinite(n)) return ""
  return `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

/** Text for an input box: the plain number with two decimals, blank stays blank. */
export function moneyInputText(value: PmMoney | undefined): string {
  if (value === null || value === undefined) return ""
  const n = Number(value)
  return Number.isFinite(n) ? n.toFixed(2) : ""
}

/** Numeric equality that keeps blank and 0.00 apart. */
export function sameMoney(a: PmMoney | undefined, b: PmMoney | undefined): boolean {
  const x = a ?? null
  const y = b ?? null
  if (x === null || y === null) return x === y
  return Number(x) === Number(y)
}

export type MoneyState = "blank" | "zero" | "value"

export function moneyState(value: PmMoney | undefined): MoneyState {
  if (value === null || value === undefined || value === "") return "blank"
  return Number(value) === 0 ? "zero" : "value"
}
