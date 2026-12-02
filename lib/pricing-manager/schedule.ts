/**
 * Scheduling helpers (RXN-171). The lab chooses a wall time in its own time zone (RXN-123);
 * the API gets it as ISO 8601 with that zone's offset plus the zone name.
 */
import { clockToInstant, todayInZone } from "@/lib/timezone/index"

export interface ScheduleInput {
  /** `YYYY-MM-DD` */
  date: string
  /** `HH:mm` */
  time: string
}

export type ScheduleCheck = { ok: true; iso: string } | { ok: false; reason: "incomplete" | "invalid" | "past" }

export function checkSchedule(input: ScheduleInput, timeZone: string, now: Date = new Date()): ScheduleCheck {
  if (!input.date || !input.time) return { ok: false, reason: "incomplete" }
  const iso = clockToInstant(input.date, input.time, timeZone)
  if (!iso) return { ok: false, reason: "invalid" }
  if (!(new Date(iso).getTime() > now.getTime())) return { ok: false, reason: "past" }
  return { ok: true, iso }
}

/** Earliest day the date picker offers: today in the lab's zone. */
export function minScheduleDate(timeZone: string, now: Date = new Date()): string {
  return todayInZone(timeZone, now)
}

/** A fresh idempotency key; falls back when `crypto.randomUUID` is missing (older browsers, insecure origins). */
export function newIdempotencyKey(): string {
  const c = typeof globalThis !== "undefined" ? (globalThis as { crypto?: Crypto }).crypto : undefined
  if (c && typeof c.randomUUID === "function") return c.randomUUID()
  return `pm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`
}
