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
import { normalizeMoney } from "@/lib/pricing-manager/money"
import { appendCustomerIdQuery } from "@/lib/customer-scope"
import type {
  PmBulkAdjustRequest,
  PmBatch,
  PmBulkAdjustResult,
  PmChangeLog,
  PmChangeLogQuery,
  PmLocateResult,
  PmMethodIncomplete,
  PmPagination,
  PmPublishRequest,
  PmDraftEntryInput,
  PmDraftEntryKey,
  PmDraftSummary,
  PmEnvelope,
  PmGroup,
  PmGroupMember,
  PmJoinPreview,
  PmLeavePreview,
  PmReview,
  PmSaveEntriesResult,
  PmScopesData,
  PmScopesQuery,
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

/**
 * RXN-178: publish refused because a new teeth pricing method is not priced yet (422 `teeth_method_incomplete`).
 * Returns the top-level `incomplete` list, or null for any other error. The draft is kept.
 */
export function teethMethodIncomplete(error: unknown): PmMethodIncomplete[] | null {
  if (!(error instanceof PricingManagerApiError) || error.code !== "teeth_method_incomplete") return null
  const list = (error.body as { incomplete?: unknown } | null)?.incomplete
  return Array.isArray(list) ? (list as PmMethodIncomplete[]) : []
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
  for (const key of ["search", "category", "subcategory", "status"] as const) {
    const value = query[key]
    if (value) params.set(key, value)
  }
  // `name`, `code`, `category`, `stage_type` or `price`, a leading `-` for descending. Anything else is left out, which keeps
  // the section's own order (stages by sequence, the rest by name).
  if (query.sort && /^-?(name|code|category|stage_type|price)$/.test(query.sort)) params.set("sort", query.sort)
  else if (query.sort === "asc" || query.sort === "desc") params.set("sort", query.sort === "asc" ? "name" : "-name")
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

// ---------------------------------------------------------------------------
// Scopes, groups and membership (RXN-170)
// ---------------------------------------------------------------------------

/** Endpoint 1: scope selector data (groups and connections). `q` is a partial, case-insensitive name search. */
export async function getScopes(query: PmScopesQuery = {}): Promise<PmEnvelope<PmScopesData>> {
  const params = new URLSearchParams()
  if (query.q) params.set("q", query.q)
  if (query.type) params.set("type", query.type)
  params.set("page", String(query.page ?? 1))
  return request<PmEnvelope<PmScopesData>>(`/scopes?${params.toString()}`)
}

/** Endpoint 3: groups. Create, rename and delete are immediate (names are not prices). */
export async function listGroups(): Promise<PmGroup[]> {
  const res = await request<PmEnvelope<PmGroup[]>>("/groups")
  return res.data ?? []
}

export async function createGroup(name: string): Promise<PmGroup> {
  const res = await request<PmEnvelope<PmGroup>>("/groups", json("POST", { name }))
  return res.data
}

export async function renameGroup(id: number, name: string): Promise<PmGroup> {
  const res = await request<PmEnvelope<PmGroup>>(`/groups/${id}`, json("PUT", { name }))
  return res.data
}

/** Only an empty group can be deleted; the server answers 422 or 409 otherwise. */
export async function deleteGroup(id: number): Promise<void> {
  await request<PmEnvelope<unknown>>(`/groups/${id}`, json("DELETE"))
}

/** Endpoint 4: members of a group (offices only for now). */
export async function getGroupMembers(id: number, query: { q?: string; type?: "office" } = {}): Promise<PmGroupMember[]> {
  const params = new URLSearchParams()
  if (query.q) params.set("q", query.q)
  if (query.type) params.set("type", query.type)
  const qs = params.toString()
  const res = await request<PmEnvelope<PmGroupMember[]>>(`/groups/${id}/members${qs ? `?${qs}` : ""}`)
  return res.data ?? []
}

/** Endpoint 5: dry run of a join. Nothing is written. */
export async function previewJoin(groupId: number, officeId: number): Promise<PmJoinPreview> {
  const res = await request<PmEnvelope<PmJoinPreview>>(`/groups/${groupId}/join-preview`, json("POST", { office_id: officeId }))
  return normalizeJoinPreview(res.data)
}

/** Membership applies at once (no draft): the office joins the group, or moves from the group it was in. */
export async function joinGroup(groupId: number, officeId: number, replaceKeys: string[] = []): Promise<void> {
  await request<PmEnvelope<unknown>>(`/groups/${groupId}/members/join`, json("POST", { office_id: officeId, replace_keys: replaceKeys }))
}

export async function leaveGroup(groupId: number, officeId: number): Promise<void> {
  await request<PmEnvelope<unknown>>(`/groups/${groupId}/members/leave`, json("POST", { office_id: officeId }))
}

/** Endpoint 5: dry run of a leave. Nothing is written. */
export async function previewLeave(groupId: number, officeId: number): Promise<PmLeavePreview> {
  const res = await request<PmEnvelope<PmLeavePreview>>(`/groups/${groupId}/leave-preview`, json("POST", { office_id: officeId }))
  return normalizeLeavePreview(res.data)
}

/** The built API sends preview amounts as numbers (`99`); the UI works with "99.00" strings. */
export function normalizeJoinPreview(data: PmJoinPreview): PmJoinPreview {
  return {
    ...data,
    replace: (data.replace ?? []).map((r) => ({ ...r, office_value: normalizeMoney(r.office_value), group_value: normalizeMoney(r.group_value) })),
    fill_count: data.fill_count ?? 0,
    keep_count: data.keep_count ?? 0,
  }
}

export function normalizeLeavePreview(data: PmLeavePreview): PmLeavePreview {
  return {
    ...data,
    delete: (data.delete ?? []).map((r) => ({ ...r, office_value: normalizeMoney(r.office_value), fallback_value: normalizeMoney(r.fallback_value) })),
  }
}

/** Endpoint 17 (built as `GET /offices/{officeId}/required-addons`): only the required flags exist. */
export async function getRequiredAddons(officeId: number): Promise<Array<{ product_id: number; addon_id: number; is_required: boolean }>> {
  const res = await request<PmEnvelope<Array<{ product_id: number; addon_id: number; is_required: boolean }>>>(`/offices/${officeId}/required-addons`)
  return res.data ?? []
}

/** Endpoint 10: the whole draft across scopes. */
export async function getReview(): Promise<PmReview> {
  const res = await request<PmEnvelope<PmReview>>("/draft/review")
  return res.data
}

// ---------------------------------------------------------------------------
// Review, publish, batches and change logs (RXN-171)
// ---------------------------------------------------------------------------

/** Endpoint 11: delete the whole draft. The caller confirms first. */
export async function discardDraft(): Promise<void> {
  await request<PmEnvelope<unknown>>("/draft/discard", json("POST"))
}

/** Endpoint 12: publish now or schedule. Answers 202 with the batch; the idempotency key makes a double click safe. */
export async function publishDraft(body: PmPublishRequest): Promise<PmBatch> {
  const res = await request<PmEnvelope<{ batch: PmBatch }>>("/draft/publish", {
    method: "POST",
    headers: { "Idempotency-Key": body.idempotency_key },
    body: JSON.stringify(body),
  })
  return res.data.batch
}

/** Endpoint 13. `status` may be a comma separated list. */
export async function listBatches(status?: string): Promise<PmBatch[]> {
  const res = await request<PmEnvelope<PmBatch[]>>(`/batches${status ? `?status=${encodeURIComponent(status)}` : ""}`)
  return res.data ?? []
}

export async function getBatch(id: number): Promise<PmBatch> {
  const res = await request<PmEnvelope<PmBatch>>(`/batches/${id}`)
  return res.data
}

/** Endpoint 14: cancel or reschedule a scheduled batch, retry the failed offices of a partial one. */
export async function cancelBatch(id: number): Promise<PmBatch> {
  const res = await request<PmEnvelope<PmBatch>>(`/batches/${id}/cancel`, json("POST"))
  return res.data
}

export async function rescheduleBatch(id: number, effectiveAt: string, timezone?: string): Promise<PmBatch> {
  const res = await request<PmEnvelope<PmBatch>>(`/batches/${id}/reschedule`, json("POST", { effective_at: effectiveAt, timezone }))
  return res.data
}

export async function retryBatch(id: number): Promise<PmBatch> {
  const res = await request<PmEnvelope<PmBatch>>(`/batches/${id}/retry`, json("POST"))
  return res.data
}

export function buildChangeLogQueryString(query: PmChangeLogQuery): string {
  const params = new URLSearchParams()
  if (query.scope_type) params.set("scope_type", query.scope_type)
  if (query.scope_id !== undefined) params.set("scope_id", String(query.scope_id))
  if (query.product_id !== undefined) params.set("product_id", String(query.product_id))
  if (query.author_id !== undefined) params.set("author_id", String(query.author_id))
  for (const key of ["q", "from", "to"] as const) if (query[key]) params.set(key, query[key] as string)
  params.set("page", String(query.page ?? 1))
  return params.toString()
}

/** Endpoint 15: audit log, newest first. */
export async function getChangeLogs(query: PmChangeLogQuery): Promise<{ data: PmChangeLog[]; pagination?: PmPagination }> {
  const res = await request<PmEnvelope<PmChangeLog[]>>(`/change-logs?${buildChangeLogQueryString(query)}`)
  return { data: res.data ?? [], pagination: res.pagination }
}

/** Endpoint 16: where a log entry lives now, or `{ fallback: true, snapshot }` when the row no longer exists. */
export async function locateChangeLog(id: number): Promise<PmLocateResult> {
  const res = await request<PmEnvelope<PmLocateResult>>(`/change-logs/${id}/locate`)
  return res.data
}
