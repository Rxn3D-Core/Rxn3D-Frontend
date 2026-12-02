"use client"

import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { FRESH_LIST_QUERY_OPTIONS } from "@/lib/cache/frontend-list-cache"
import { getActiveCustomerId } from "@/lib/customer-scope"
import { patchFieldDraft } from "@/lib/pricing-manager/fields"
import {
  bulkAdjust,
  getDraft,
  getSection,
  PricingManagerApiError,
  removeDraftEntries,
  saveDraftEntries,
} from "@/services/pricing-manager-service"
import type {
  PmBulkAdjustRequest,
  PmDraftEntryInput,
  PmDraftEntryKey,
  PmDraftOverlay,
  PmSectionId,
  PmSectionQuery,
  PmSectionResponse,
} from "@/types/pricing-manager"

/** Prefix is listed in TRANSACTIONAL_QUERY_KEY_PREFIXES: drafts are server state and are never persisted locally. */
export const PRICING_MANAGER_KEY = "pricing-manager"

/** Retry once on network/5xx, never on 4xx (403 and 404 pricing_manager_disabled show their own state at once). */
function retryUnlessClientError(failureCount: number, error: unknown): boolean {
  if (error instanceof PricingManagerApiError && error.status >= 400 && error.status < 500) return false
  return failureCount < 1
}

export const pricingKeys = {
  all: (customerId: string | null) => [PRICING_MANAGER_KEY, customerId] as const,
  sections: (customerId: string | null) => [PRICING_MANAGER_KEY, customerId, "section"] as const,
  section: (customerId: string | null, section: PmSectionId, query: PmSectionQuery) =>
    [PRICING_MANAGER_KEY, customerId, "section", section, query.scope.type, query.scope.id, query] as const,
  draft: (customerId: string | null) => [PRICING_MANAGER_KEY, customerId, "draft"] as const,
}

export function usePricingSection(section: PmSectionId, query: PmSectionQuery, enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.section(customerId, section, query),
    queryFn: () => getSection(section, query),
    ...FRESH_LIST_QUERY_OPTIONS,
    placeholderData: keepPreviousData,
    retry: retryUnlessClientError,
    enabled,
  })
}

/** The lab's open draft (null when none). Survives section, filter and scope changes and reloads because it is server state. */
export function usePricingDraft(enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.draft(customerId),
    queryFn: getDraft,
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: retryUnlessClientError,
    enabled,
  })
}

function overlayFor(entry: PmDraftEntryInput): PmDraftOverlay {
  return {
    op: entry.op,
    value: entry.op === "set" ? (entry.value ?? null) : null,
    mode: entry.mode ?? null,
    flag: entry.flag ?? null,
  }
}

function patchCachedSections(
  queryClient: QueryClient,
  customerId: string | null,
  apply: (rows: PmSectionResponse["data"], scopeType: string, scopeId: number) => PmSectionResponse["data"],
) {
  // setQueriesData cannot see the query key in its updater, so walk the cache.
  for (const query of queryClient.getQueryCache().findAll({ queryKey: pricingKeys.sections(customerId) })) {
    const data = query.state.data as PmSectionResponse | undefined
    if (!data) continue
    const [, , , , scopeType, scopeId] = query.queryKey as unknown as [string, string | null, string, string, string, number | null]
    queryClient.setQueryData<PmSectionResponse>(query.queryKey, {
      ...data,
      data: apply(data.data, scopeType, scopeId ?? 0),
    })
  }
}

/** Optimistic: the overlay appears on the row at once; the server answer then replaces it. */
export function useSaveDraftEntries() {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  return useMutation({
    mutationFn: ({ entries, ifVersion }: { entries: PmDraftEntryInput[]; ifVersion?: number }) =>
      saveDraftEntries(entries, ifVersion),
    onMutate: async ({ entries }) => {
      await queryClient.cancelQueries({ queryKey: pricingKeys.sections(customerId) })
      patchCachedSections(queryClient, customerId, (rows, scopeType, scopeId) => {
        let next = rows
        for (const entry of entries) {
          if (entry.scope_type === scopeType && entry.scope_id === scopeId) {
            next = patchFieldDraft(next, entry.field_key, overlayFor(entry))
          }
        }
        return next
      })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.all(customerId) })
    },
  })
}

export function useRemoveDraftEntries() {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  return useMutation({
    mutationFn: (keys: PmDraftEntryKey[]) => removeDraftEntries(keys),
    onMutate: async (keys) => {
      await queryClient.cancelQueries({ queryKey: pricingKeys.sections(customerId) })
      patchCachedSections(queryClient, customerId, (rows, scopeType, scopeId) => {
        let next = rows
        for (const key of keys) {
          if (key.scope_type === scopeType && key.scope_id === scopeId) next = patchFieldDraft(next, key.field_key, null)
        }
        return next
      })
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: pricingKeys.all(customerId) })
    },
  })
}

/** `preview: true` never writes. A non-preview call writes draft entries, so lists and the draft are refreshed. */
export function useBulkAdjust() {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  return useMutation({
    mutationFn: (body: PmBulkAdjustRequest) => bulkAdjust(body),
    onSuccess: (_result, body) => {
      if (!body.preview) void queryClient.invalidateQueries({ queryKey: pricingKeys.all(customerId) })
    },
  })
}
