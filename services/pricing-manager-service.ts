/**
 * Lab Pricing Manager API (RXN-162, design doc section E).
 * Base: `/library/pricing-manager` (NEXT_PUBLIC_API_BASE_URL already ends in /v1).
 * Envelope: `{ success, message, data, pagination? }`. Money is a "10.00" string, blank is null.
 *
 * Uses `ApiService.request` (token, 401 handling). The active profile's `customer_id` is added
 * explicitly because ApiService only does it for profile-scoped roles and a superadmin acting as
 * lab admin needs it too.
 */

import { ApiService } from "@/lib/api-service"
import { appendCustomerIdQuery } from "@/lib/customer-scope"
import type {
  PmBulkAdjustRequest,
  PmBulkAdjustResult,
  PmDraftEntryInput,
  PmDraftEntryKey,
  PmDraftSummary,
  PmEnvelope,
  PmSaveEntriesResult,
  PmSectionId,
  PmSectionQuery,
  PmSectionResponse,
} from "@/types/pricing-manager"

export const PRICING_MANAGER_BASE = "/library/pricing-manager"

/** Errors carry the HTTP status and body (ApiService attaches them). */
export class PricingManagerApiError extends Error {
  readonly status: number
  readonly code: string | null
  readonly body: unknown

  constructor(message: string, status: number, code: string | null, body: unknown) {
    super(message)
    this.name = "PricingManagerApiError"
    this.status = status
    this.code = code
    this.body = body
  }
}

export function isPricingManagerDisabled(error: unknown): boolean {
  return error instanceof PricingManagerApiError && error.status === 404 && error.code === "pricing_manager_disabled"
}

export function isPricingManagerForbidden(error: unknown): boolean {
  return error instanceof PricingManagerApiError && error.status === 403
}

export function isDraftConflict(error: unknown): boolean {
  return error instanceof PricingManagerApiError && error.status === 409 && error.code === "draft_conflict"
}

function toApiError(error: unknown): PricingManagerApiError {
  if (error instanceof PricingManagerApiError) return error
  const e = error as { message?: string; status?: number; body?: { error?: string; code?: string; message?: string } }
  const body = e?.body
  return new PricingManagerApiError(
    body?.message || e?.message || "Request failed",
    typeof e?.status === "number" ? e.status : 0,
    body?.error ?? body?.code ?? (typeof body?.message === "string" && body.message === "pricing_manager_disabled" ? body.message : null),
    body,
  )
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  try {
    return await ApiService.request<T>(appendCustomerIdQuery(`${PRICING_MANAGER_BASE}${path}`), init)
  } catch (error) {
    throw toApiError(error)
  }
}

function json(method: "POST" | "PUT" | "DELETE", body?: unknown): RequestInit {
  return { method, body: body === undefined ? undefined : JSON.stringify(body) }
}

export function buildSectionQueryString(query: PmSectionQuery): string {
  const params = new URLSearchParams()
  params.set("scope_type", query.scope.type)
  if (query.scope.id !== null) params.set("scope_id", String(query.scope.id))
  for (const key of ["search", "category", "subcategory", "status", "sort"] as const) {
    const value = query[key]
    if (value) params.set(key, value)
  }
  params.set("page", String(query.page ?? 1))
  params.set("per_page", String(query.per_page ?? 25))
  return params.toString()
}

export function getSection(section: PmSectionId, query: PmSectionQuery): Promise<PmSectionResponse> {
  return request<PmSectionResponse>(`/sections/${section}?${buildSectionQueryString(query)}`)
}

/** Endpoint 6: the lab's open draft, or null. */
export async function getDraft(): Promise<PmDraftSummary | null> {
  const res = await request<PmEnvelope<PmDraftSummary | null>>("/draft")
  return res.data ?? null
}

/** Endpoint 7: upsert draft entries. `ifVersion` only produces a warning, never a block. */
export async function saveDraftEntries(entries: PmDraftEntryInput[], ifVersion?: number): Promise<PmSaveEntriesResult> {
  const res = await request<PmEnvelope<PmSaveEntriesResult>>(
    "/draft/entries",
    json("PUT", { ...(ifVersion !== undefined ? { if_version: ifVersion } : {}), entries }),
  )
  return res.data
}

/** Endpoint 8: remove draft entries (undo an edit). */
export async function removeDraftEntries(keys: PmDraftEntryKey[]): Promise<{ version: number }> {
  const res = await request<PmEnvelope<{ version: number }>>("/draft/entries/remove", json("POST", { keys }))
  return res.data
}

/** Endpoint 9: bulk adjust. `preview: true` returns before/after without writing. */
export async function bulkAdjust(body: PmBulkAdjustRequest): Promise<PmBulkAdjustResult> {
  const res = await request<PmEnvelope<PmBulkAdjustResult>>("/draft/bulk-adjust", json("POST", body))
  return res.data
}
