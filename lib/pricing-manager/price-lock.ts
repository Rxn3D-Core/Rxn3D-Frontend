/**
 * Price lock on invoices (RXN-162, FE-4, design doc D2 and E endpoint 18).
 * Read only: the invoice carries `price_locked`, `priced_at` and `price_lock_state`. There is no
 * reprice action and no billing setting here (decision G4).
 */

export interface PriceLockFields {
  price_locked?: boolean | null
  priced_at?: string | null
  /** `locked`, or `frozen` for an invoice that existed before the lab switched office pricing on. */
  price_lock_state?: string | null
}

export interface PriceLockInfo {
  locked: boolean
  pricedAt: string | null
  state: "locked" | "frozen" | null
}

/** An invoice is shown as locked when the backend says so or sends a lock state. Missing fields mean "not locked". */
export function readPriceLock(invoice: PriceLockFields | null | undefined): PriceLockInfo {
  const raw = (invoice?.price_lock_state ?? "").toString().toLowerCase()
  const state = raw === "locked" || raw === "frozen" ? raw : null
  const locked = invoice?.price_locked === true || state !== null
  return { locked, pricedAt: invoice?.priced_at ?? null, state: locked ? (state ?? "locked") : null }
}
