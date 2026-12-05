"use client"

import { useEffect } from "react"
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query"
import { FRESH_LIST_QUERY_OPTIONS } from "@/lib/cache/frontend-list-cache"
import { getActiveCustomerId } from "@/lib/customer-scope"
import { patchFieldDraft } from "@/lib/pricing-manager/fields"
import {
  bulkAdjust,
  cancelBatch,
  discardDraft,
  getBatch,
  getChangeLogs,
  listBatches,
  locateChangeLog,
  publishDraft,
  rescheduleBatch,
  retryBatch,
  createGroup,
  joinGroup,
  leaveGroup,
  deleteGroup,
  getDraft,
  getGroupMembers,
  getRequiredAddons,
  getReview,
  getScopes,
  getSection,
  listGroups,
  previewJoin,
  previewLeave,
  renameGroup,
  PricingManagerApiError,
  removeDraftEntries,
  saveDraftEntries,
} from "@/services/pricing-manager-service"
import type {
  PmBatch,
  PmBulkAdjustRequest,
  PmChangeLogQuery,
  PmPublishRequest,
  PmDraftEntryInput,
  PmDraftEntryKey,
  PmDraftOverlay,
  PmRepeatMode,
  PmScopesQuery,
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
  scopes: (customerId: string | null, query: PmScopesQuery) => [PRICING_MANAGER_KEY, customerId, "scopes", query] as const,
  groups: (customerId: string | null) => [PRICING_MANAGER_KEY, customerId, "groups"] as const,
  members: (customerId: string | null, groupId: number, q: string) =>
    [PRICING_MANAGER_KEY, customerId, "members", groupId, q] as const,
  review: (customerId: string | null) => [PRICING_MANAGER_KEY, customerId, "review"] as const,
  batches: (customerId: string | null) => [PRICING_MANAGER_KEY, customerId, "batches"] as const,
  batch: (customerId: string | null, id: number) => [PRICING_MANAGER_KEY, customerId, "batch", id] as const,
  logs: (customerId: string | null, query: PmChangeLogQuery) => [PRICING_MANAGER_KEY, customerId, "logs", query] as const,
  required: (customerId: string | null, officeId: number) => [PRICING_MANAGER_KEY, customerId, "required", officeId] as const,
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
    // A method entry (RXN-178) overlays no price box; its mode is a teeth strategy, not a repeat mode.
    mode: entry.kind === "method" ? null : ((entry.mode as PmRepeatMode | null | undefined) ?? null),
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

/** Connection selector data. Searching is server side: partial, case-insensitive. */
export function useScopes(query: PmScopesQuery, enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.scopes(customerId, query),
    queryFn: () => getScopes(query),
    ...FRESH_LIST_QUERY_OPTIONS,
    placeholderData: keepPreviousData,
    retry: retryUnlessClientError,
    enabled,
  })
}

export function useGroups(enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.groups(customerId),
    queryFn: listGroups,
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: retryUnlessClientError,
    enabled,
  })
}

export function useGroupMembers(groupId: number | null, q: string, enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.members(customerId, groupId ?? 0, q),
    queryFn: () => getGroupMembers(groupId as number, { q: q || undefined }),
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: retryUnlessClientError,
    enabled: enabled && groupId !== null,
  })
}

/** Create, rename and delete of groups are immediate (names are not prices). */
export function useGroupMutations() {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  const refresh = () => void queryClient.invalidateQueries({ queryKey: pricingKeys.all(customerId) })
  return {
    create: useMutation({ mutationFn: (name: string) => createGroup(name), onSuccess: refresh }),
    rename: useMutation({ mutationFn: ({ id, name }: { id: number; name: string }) => renameGroup(id, name), onSuccess: refresh }),
    remove: useMutation({ mutationFn: (id: number) => deleteGroup(id), onSuccess: refresh }),
  }
}

/** Join and leave apply at once; every price on screen can change, so everything cached is refreshed. */
export function useMembershipMutations() {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  const refresh = () => void queryClient.invalidateQueries({ queryKey: pricingKeys.all(customerId) })
  return {
    join: useMutation({
      mutationFn: ({ groupId, officeId, replaceKeys }: { groupId: number; officeId: number; replaceKeys: string[] }) => joinGroup(groupId, officeId, replaceKeys),
      onSuccess: refresh,
    }),
    leave: useMutation({ mutationFn: ({ groupId, officeId }: { groupId: number; officeId: number }) => leaveGroup(groupId, officeId), onSuccess: refresh }),
  }
}

/** Dry runs. They never write, so no cache is touched. */
export function useJoinPreview() {
  return useMutation({ mutationFn: ({ groupId, officeId }: { groupId: number; officeId: number }) => previewJoin(groupId, officeId) })
}

export function useLeavePreview() {
  return useMutation({ mutationFn: ({ groupId, officeId }: { groupId: number; officeId: number }) => previewLeave(groupId, officeId) })
}

/** The whole draft across scopes (also used to mark pending joins and leaves in the group panel). */
export function usePricingReview(enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.review(customerId),
    queryFn: getReview,
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: retryUnlessClientError,
    enabled,
  })
}

/** Published required-add-on flags of one office (E endpoint 17). A failure (BE-5 not deployed) just means no checkbox. */
export function useRequiredAddons(officeId: number | null, enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.required(customerId, officeId ?? 0),
    queryFn: () => getRequiredAddons(officeId as number),
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: false,
    enabled: enabled && officeId !== null,
  })
}

const ACTIVE_BATCH_STATUSES = "scheduled,queued,applying,partial,failed"

/** Batches that are not finished (or finished with a problem). Not polled: refreshed when the draft or a batch changes. */
export function usePricingBatches(enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.batches(customerId),
    queryFn: () => listBatches(ACTIVE_BATCH_STATUSES),
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: retryUnlessClientError,
    enabled,
  })
}

const TERMINAL: PmBatch["status"][] = ["applied", "partial", "failed", "cancelled", "scheduled"]

/** Progress of one batch: refetched every 2 seconds while it is queued or applying, then it stops. */
export function usePricingBatch(id: number | null, enabled = true) {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  const query = useQuery({
    queryKey: pricingKeys.batch(customerId, id ?? 0),
    queryFn: () => getBatch(id as number),
    ...FRESH_LIST_QUERY_OPTIONS,
    retry: retryUnlessClientError,
    enabled: enabled && id !== null,
    refetchInterval: (q) => {
      const status = q.state.data?.status
      return status && TERMINAL.includes(status) ? false : 2000
    },
  })
  // When prices were written (fully or partly), every price list must show them.
  const status = query.data?.status
  useEffect(() => {
    if (status === "applied" || status === "partial") void queryClient.invalidateQueries({ queryKey: [PRICING_MANAGER_KEY, customerId] })
  }, [status, queryClient, customerId])
  return query
}

function useRefreshAll() {
  const queryClient = useQueryClient()
  const customerId = getActiveCustomerId()
  return () => void queryClient.invalidateQueries({ queryKey: pricingKeys.all(customerId) })
}

/** Publishing removes the draft: every list and the draft indicator are refreshed. */
export function usePublishDraft() {
  const refresh = useRefreshAll()
  return useMutation({ mutationFn: (body: PmPublishRequest) => publishDraft(body), onSuccess: refresh })
}

export function useDiscardDraft() {
  const refresh = useRefreshAll()
  return useMutation({ mutationFn: () => discardDraft(), onSuccess: refresh })
}

export function useBatchActions() {
  const refresh = useRefreshAll()
  return {
    cancel: useMutation({ mutationFn: (id: number) => cancelBatch(id), onSuccess: refresh }),
    reschedule: useMutation({
      mutationFn: ({ id, effectiveAt, timezone }: { id: number; effectiveAt: string; timezone?: string }) => rescheduleBatch(id, effectiveAt, timezone),
      onSuccess: refresh,
    }),
    retry: useMutation({ mutationFn: (id: number) => retryBatch(id), onSuccess: refresh }),
  }
}

export function useChangeLogs(query: PmChangeLogQuery, enabled = true) {
  const customerId = getActiveCustomerId()
  return useQuery({
    queryKey: pricingKeys.logs(customerId, query),
    queryFn: () => getChangeLogs(query),
    ...FRESH_LIST_QUERY_OPTIONS,
    placeholderData: keepPreviousData,
    retry: retryUnlessClientError,
    enabled,
  })
}

export function useLocateChangeLog() {
  return useMutation({ mutationFn: (id: number) => locateChangeLog(id) })
}
