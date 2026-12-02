"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { History, Layers, Loader2, Search, ShieldAlert, SlidersHorizontal, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ApplyChangesButton } from "@/components/pricing-manager/apply-changes-button"
import { BulkAdjustModal } from "@/components/pricing-manager/bulk-adjust-modal"
import { InvoiceModeBanner } from "@/components/pricing-manager/invoice-mode-banner"
import { ManageGroupsModal } from "@/components/pricing-manager/manage-groups-modal"
import { RequiredAddonCheckbox } from "@/components/pricing-manager/required-addon-checkbox"
import { RepeatStagesTable } from "@/components/pricing-manager/repeat-stages-table"
import { PublicationsModal } from "@/components/pricing-manager/publications-modal"
import { ReviewModal } from "@/components/pricing-manager/review-modal"
import { ScopeBar } from "@/components/pricing-manager/scope-bar"
import { ScopePicker } from "@/components/pricing-manager/scope-picker"
import { SectionNav } from "@/components/pricing-manager/section-nav"
import { SectionTable } from "@/components/pricing-manager/section-table"
import { useAuth } from "@/contexts/auth-context"
import { usePricingBatches, usePricingDraft, usePricingReview, usePricingSection, useRequiredAddons } from "@/hooks/use-pricing-manager"
import { usePricingEdits } from "@/hooks/use-pricing-edits"
import { pricingManagerAccess } from "@/lib/pricing-manager/access"
import { requiredFieldFor, rowHasDetail, STAGE_ONLY_TABS } from "@/lib/pricing-manager/fields"
import { PRICING_MANAGER_PATH, parseSection, sectionsForView, type InvoiceView } from "@/lib/pricing-manager/sections"
import { readUiValue, writeUiValue } from "@/lib/pricing-manager/ui-storage"
import { useViewerTimeZone } from "@/lib/timezone/use-viewer-time-zone"
import { isPricingManagerDisabled, isPricingManagerForbidden } from "@/services/pricing-manager-service"
import type { PmField, PmRow, PmScope, PmScopeType, PmSectionId } from "@/types/pricing-manager"

const PER_PAGE_OPTIONS = [25, 50, 100] as const
const ALL = "__all__"

/** "Jump to change" from the change log: `?highlight=<record id>&hl_tab=<tab>&hl_page=<n>` next to section and scope. */
function parseJump(params: URLSearchParams): { recordId: number; tab: string | null; page: number } | null {
  const recordId = Number(params.get("highlight"))
  if (!Number.isFinite(recordId) || recordId <= 0) return null
  const page = Number(params.get("hl_page"))
  return { recordId, tab: params.get("hl_tab"), page: Number.isFinite(page) && page > 0 ? page : 1 }
}

/** `?scope=office&scope_id=7`. A non-lab scope without an id means "choose one first". */
function parseScope(params: URLSearchParams): PmScope {
  const type = params.get("scope")
  const id = Number(params.get("scope_id"))
  if (type === "office" || type === "group") return { type, id: Number.isFinite(id) && id > 0 ? id : null }
  return { type: "lab", id: null }
}

export function PricingManagerPage() {
  const { t } = useTranslation()
  const router = useRouter()
  const pathname = usePathname() ?? PRICING_MANAGER_PATH
  const searchParams = useSearchParams()
  const { isSuperadmin, isActingAsLabAdmin, hasPermission, isLoading: authLoading } = useAuth()

  const access = pricingManagerAccess({ fullAccess: isSuperadmin || isActingAsLabAdmin, hasPermission })
  const canEdit = access === "edit"

  // Invoice view is a display toggle only; remembered per viewer in the browser, never sent anywhere.
  const [invoiceView, setInvoiceViewState] = useState<InvoiceView>("stage")
  const [navCollapsed, setNavCollapsed] = useState(false)
  useEffect(() => {
    if (readUiValue("invoice-view") === "product") setInvoiceViewState("product")
    if (readUiValue("nav-collapsed") === "1") setNavCollapsed(true)
  }, [])
  const setInvoiceView = (view: InvoiceView) => {
    setInvoiceViewState(view)
    writeUiValue("invoice-view", view)
  }
  const toggleNav = () => {
    setNavCollapsed((v) => {
      writeUiValue("nav-collapsed", v ? "0" : "1")
      return !v
    })
  }

  const visibleSections = sectionsForView(invoiceView)
  const requested = parseSection(searchParams?.get("section"))
  const section: PmSectionId = visibleSections.some((s) => s.id === requested) ? requested : "products"
  const scope = useMemo(() => parseScope(new URLSearchParams(searchParams?.toString() ?? "")), [searchParams])
  const hiddenTabs = invoiceView === "product" ? STAGE_ONLY_TABS : []

  const setUrl = useCallback(
    (next: { section?: PmSectionId; scope?: PmScope }) => {
      const params = new URLSearchParams(searchParams?.toString() ?? "")
      if (next.section) params.set("section", next.section)
      if (next.scope) {
        params.delete("scope")
        params.delete("scope_id")
        if (next.scope.type !== "lab") {
          params.set("scope", next.scope.type)
          if (next.scope.id !== null) params.set("scope_id", String(next.scope.id))
        }
      }
      router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    },
    [pathname, router, searchParams],
  )

  // Filters live in page state; the draft itself is on the server and is not affected by them.
  const [searchText, setSearchText] = useState("")
  const [search, setSearch] = useState("")
  const [category, setCategory] = useState("")
  const [status, setStatus] = useState("")
  const [sort, setSort] = useState("name")
  const [page, setPage] = useState(1)
  const [perPage, setPerPage] = useState<number>(25)

  useEffect(() => {
    const id = setTimeout(() => setSearch(searchText.trim()), 300)
    return () => clearTimeout(id)
  }, [searchText])

  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const [detailTabs, setDetailTabs] = useState<Record<number, string>>({})
  const [bulkOpen, setBulkOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [pubsOpen, setPubsOpen] = useState(false)
  const timeZone = useViewerTimeZone()
  // Jump from the change log: read once, apply after the first reset, then drop the params from the URL.
  const [jump] = useState(() => parseJump(new URLSearchParams(searchParams?.toString() ?? "")))
  const jumpPending = useRef(jump)
  const [highlightId, setHighlightId] = useState<number | null>(null)
  const [groupsOpen, setGroupsOpen] = useState(false)

  const scopeKey = `${scope.type}:${scope.id ?? 0}`
  const lastResetKey = useRef<string | null>(null)
  useEffect(() => {
    // Runs when the section or scope changes (React strict mode runs effects twice: the same key is skipped).
    const key = `${section}|${scopeKey}`
    if (lastResetKey.current === key) return
    lastResetKey.current = key
    // Other sections have other categories; selection belongs to one section and scope.
    setCategory("")
    setStatus("")
    setSelected(new Set())
    const j = jumpPending.current
    jumpPending.current = null
    if (j) {
      setPage(j.page)
      setExpanded(new Set([j.recordId]))
      if (j.tab) setDetailTabs((prev) => ({ ...prev, [j.recordId]: j.tab as string }))
      setHighlightId(j.recordId)
      const params = new URLSearchParams(window.location.search)
      for (const k of ["highlight", "hl_tab", "hl_page"]) params.delete(k)
      router.replace(`${pathname}?${params.toString()}`, { scroll: false })
    } else {
      setPage(1)
      setExpanded(new Set())
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [section, scopeKey])

  // Clicking anywhere clears the highlight (handoff: "clicking away clears it").
  useEffect(() => {
    if (highlightId === null) return
    const clear = () => setHighlightId(null)
    document.addEventListener("pointerdown", clear, { once: true })
    return () => document.removeEventListener("pointerdown", clear)
  }, [highlightId])

  const query = { scope, search, category, status, sort, page, per_page: perPage }
  // A non-lab scope needs a chosen office or group before there is anything to load.
  const scopeChosen = scope.type === "lab" || scope.id !== null
  const sectionQuery = usePricingSection(section, query, access !== "none" && scopeChosen)
  const draftQuery = usePricingDraft(access !== "none")
  const draft = draftQuery.data ?? null
  const batchesQuery = usePricingBatches(access !== "none")
  const edits = usePricingEdits(scope, canEdit, draft?.version)
  // Required add-ons exist for an office only. Published flags come from endpoint 17, drafts from the review.
  const isOffice = scope.type === "office" && scope.id !== null && access !== "none"
  const requiredQuery = useRequiredAddons(scope.id, isOffice)
  const reviewQuery = usePricingReview(isOffice)

  const rows = sectionQuery.data?.data ?? []
  const pagination = sectionQuery.data?.pagination
  const meta = sectionQuery.data?.meta

  const categories = useMemo(() => {
    if (meta?.categories?.length) return meta.categories
    return [...new Set(rows.map((r) => r.record.category).filter((c): c is string => !!c))].sort()
  }, [meta, rows])

  // Bring the highlighted row into view once its page has loaded.
  const highlightedLoaded = highlightId !== null && rows.some((r) => r.record.id === highlightId)
  useEffect(() => {
    if (highlightedLoaded) document.querySelector(`[data-testid="pm-row-${highlightId}"]`)?.scrollIntoView({ block: "center" })
  }, [highlightedLoaded, highlightId])

  const expandableIds = rows.filter((r) => rowHasDetail(r, hiddenTabs)).map((r) => r.record.id)
  const selectedRows = rows.filter((r) => selected.has(r.record.id))

  const onSort = (column: "name") => setSort((prev) => (prev === column ? `-${column}` : column))
  const toggleSelected = (id: number) =>
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  const toggleExpanded = (id: number) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })

  if (authLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-base text-gray-600">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        {t("pricingManager.loading", "Loading...")}
      </div>
    )
  }

  if (access === "none" || isPricingManagerForbidden(sectionQuery.error)) {
    return (
      <div data-testid="pm-access-denied" role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <ShieldAlert className="h-10 w-10 text-[#CF0202]" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-gray-900">{t("pricingManager.accessDenied.title", "Access denied")}</h1>
        <p className="max-w-md text-base text-gray-700">
          {t("pricingManager.accessDenied.body", "You need Product Management access to use the Pricing Manager.")}
        </p>
      </div>
    )
  }

  const enabledScopes: PmScopeType[] = ["lab", "office", "group"]

  /** Required add-on checkbox: Individual Connections only, next to a product-linked add-on's price. */
  const renderFieldExtra = (field: PmField, row: PmRow) => {
    if (scope.type !== "office" || !field.field_key.startsWith("addon_price:")) return null
    const requiredKey = field.field_key.replace(/^addon_price:/, "required_addon:")
    const [productId, addonId] = field.field_key.split(":").slice(1).map(Number)
    // A backend that puts the flag into the section rows wins; otherwise endpoint 17 and the review supply it.
    const inRow = requiredFieldFor(row.fields, field)
    if (!inRow && !requiredQuery.isSuccess) return null
    const published = inRow
      ? !!inRow.flag
      : (requiredQuery.data ?? []).some((r) => r.product_id === productId && r.addon_id === addonId && r.is_required)
    const entry = (reviewQuery.data?.entries ?? []).find(
      (e) => e.kind === "required" && e.scope_type === "office" && e.scope_id === scope.id && e.field_key === requiredKey,
    )
    const draftFlag = inRow?.draft ? (inRow.draft.flag ?? null) : entry ? (entry.new_flag ?? null) : null
    return (
      <RequiredAddonCheckbox
        requiredKey={requiredKey}
        scope={scope}
        canEdit={canEdit}
        recordName={row.record.name}
        addonLabel={field.label}
        published={published}
        draftFlag={draftFlag}
        onSave={edits.saveEntry}
        onUndo={edits.undoKey}
      />
    )
  }

  return (
    <div className="flex h-full min-h-0" data-testid="pricing-manager-page">
      <SectionNav sections={visibleSections} active={section} onSelect={(id) => setUrl({ section: id })} collapsed={navCollapsed} onToggleCollapsed={toggleNav} />

      <main className="flex min-w-0 flex-1 flex-col gap-4 overflow-auto px-4 py-4">
        <header className="flex flex-col gap-2 md:flex-row md:items-start md:justify-between">
          <div>
            <h1 className="text-2xl font-semibold text-gray-900" data-testid="pm-title">
              {t("pricingManager.title", "Pricing Manager")}
            </h1>
            <p className="text-base text-gray-700">
              {t("pricingManager.subtitle", "Edit prices in one place. Product Management still owns which fields, stages and add-ons exist.")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!canEdit ? (
              <span data-testid="pm-view-only" className="rounded-full bg-gray-100 px-3 py-1 text-base font-medium text-gray-800">
                {t("pricingManager.viewOnly", "View only")}
              </span>
            ) : null}
            {batchesQuery.data && batchesQuery.data.length > 0 ? (
              <Button type="button" variant="outline" className="h-11 text-base" onClick={() => setPubsOpen(true)} data-testid="pm-publications-open">
                <Layers className="mr-2 h-5 w-5" aria-hidden="true" />
                {t("pricingManager.publications.open", "Publications: {{count}}", { count: batchesQuery.data.length })}
              </Button>
            ) : null}
            <Link
              href={`${PRICING_MANAGER_PATH}/change-logs`}
              data-testid="pm-change-logs-link"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg px-3 text-base font-medium text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
            >
              <History className="h-5 w-5" aria-hidden="true" />
              {t("pricingManager.logs.link", "Price Change Logs")}
            </Link>
            <span
              data-testid="pm-draft-indicator"
              className={
                draft && draft.entries_count > 0
                  ? "whitespace-nowrap rounded-full bg-[#FFF1D6] px-3 py-1 text-base font-medium text-[#8A5200]"
                  : "whitespace-nowrap rounded-full bg-gray-100 px-3 py-1 text-base text-gray-700"
              }
            >
              {draft && draft.entries_count > 0
                ? t("pricingManager.draft.count", "Unpublished draft changes: {{count}}", { count: draft.entries_count })
                : t("pricingManager.draft.none", "No draft changes")}
            </span>
          </div>
        </header>

        <InvoiceModeBanner value={invoiceView} onChange={setInvoiceView} />

        <ScopeBar value={scope.type} enabled={enabledScopes} onChange={(type) => setUrl({ scope: { type, id: null } })}>
          <ScopePicker scope={scope} onPick={(next) => setUrl({ scope: next })} onManageGroups={() => setGroupsOpen(true)} />
        </ScopeBar>

        <div className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end" data-testid="pm-filters">
          <label className="flex min-w-[240px] flex-1 flex-col gap-1 text-base font-medium text-gray-800">
            {t("pricingManager.filters.search", "Search")}
            <span className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden="true" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value)
                  setPage(1)
                }}
                placeholder={t("pricingManager.filters.searchPlaceholder", "Search by name or code")}
                data-testid="pm-search"
                className="h-11 w-full rounded-lg border-[1.5px] border-[#E0E0E0] bg-white pl-10 pr-3 text-base focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]"
              />
            </span>
          </label>

          {categories.length > 0 ? (
            <label className="flex min-w-[200px] flex-col gap-1 text-base font-medium text-gray-800">
              {t("pricingManager.filters.category", "Category")}
              <Select
                value={category || ALL}
                onValueChange={(v) => {
                  setCategory(v === ALL ? "" : v)
                  setPage(1)
                }}
              >
                <SelectTrigger data-testid="pm-category-filter" className="h-11 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL} className="text-base">
                    {t("pricingManager.filters.allCategories", "All categories")}
                  </SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c} className="text-base">
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
          ) : null}

          <label className="flex min-w-[160px] flex-col gap-1 text-base font-medium text-gray-800">
            {t("pricingManager.filters.status", "Status")}
            <Select
              value={status || ALL}
              onValueChange={(v) => {
                setStatus(v === ALL ? "" : v)
                setPage(1)
              }}
            >
              <SelectTrigger data-testid="pm-status-filter" className="h-11 text-base">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL} className="text-base">
                  {t("pricingManager.filters.allStatuses", "All statuses")}
                </SelectItem>
                <SelectItem value="Active" className="text-base">
                  {t("pricingManager.filters.active", "Active")}
                </SelectItem>
                <SelectItem value="Inactive" className="text-base">
                  {t("pricingManager.filters.inactive", "Inactive")}
                </SelectItem>
              </SelectContent>
            </Select>
          </label>

          <label className="flex min-w-[140px] flex-col gap-1 text-base font-medium text-gray-800">
            {t("pricingManager.filters.perPage", "Rows per page")}
            <Select
              value={String(perPage)}
              onValueChange={(v) => {
                setPerPage(Number(v))
                setPage(1)
              }}
            >
              <SelectTrigger data-testid="pm-per-page" className="h-11 text-base">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PER_PAGE_OPTIONS.map((n) => (
                  <SelectItem key={n} value={String(n)} className="text-base">
                    {n}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </label>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" size="lg" className="text-base" disabled={expandableIds.length === 0 || section === "repeat_stages"} onClick={() => setExpanded(new Set(expandableIds))} data-testid="pm-expand-all">
              {t("pricingManager.filters.expandAll", "Expand all")}
            </Button>
            <Button type="button" variant="secondary" size="lg" className="text-base" disabled={expanded.size === 0} onClick={() => setExpanded(new Set())} data-testid="pm-collapse-all">
              {t("pricingManager.filters.collapseAll", "Collapse all")}
            </Button>
            {canEdit && section !== "repeat_stages" ? (
              <Button type="button" variant="outline" size="lg" className="text-base" disabled={selected.size === 0} onClick={() => setBulkOpen(true)} data-testid="pm-bulk-open">
                <SlidersHorizontal className="mr-2 h-5 w-5" aria-hidden="true" />
                {t("pricingManager.bulk.open", "Bulk Adjust")}
                {selected.size > 0 ? ` (${selected.size})` : ""}
              </Button>
            ) : null}
          </div>
        </div>

        {search || category || status ? (
          <div className="flex flex-wrap items-center gap-2 text-base text-gray-700">
            <button
              type="button"
              data-testid="pm-clear-filters"
              onClick={() => {
                setSearchText("")
                setSearch("")
                setCategory("")
                setStatus("")
              }}
              className="inline-flex min-h-[44px] items-center gap-1 rounded-md px-2 text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              {t("pricingManager.filters.clear", "Clear filters")}
            </button>
          </div>
        ) : null}

        {!scopeChosen ? (
          <div data-testid="pm-choose-scope" className="rounded-lg border-[1.5px] border-dashed border-[#E0E0E0] bg-white p-8 text-center text-base text-gray-700">
            {scope.type === "office"
              ? t("pricingManager.scope.chooseOffice", "Search for an office to see and edit its prices.")
              : t("pricingManager.scope.chooseGroup", "Choose a group to see and edit its prices.")}
          </div>
        ) : sectionQuery.isLoading ? (
          <div data-testid="pm-loading" className="flex items-center justify-center gap-2 py-12 text-base text-gray-700">
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
            {t("pricingManager.loadingSection", "Loading prices...")}
          </div>
        ) : isPricingManagerDisabled(sectionQuery.error) ? (
          <div data-testid="pm-disabled" role="status" className="rounded-lg border-[1.5px] border-dashed border-[#E0E0E0] bg-white p-8 text-center text-base text-gray-700">
            {t("pricingManager.disabled", "The Pricing Manager is not turned on for your lab yet.")}
          </div>
        ) : sectionQuery.isError ? (
          <div data-testid="pm-error" role="alert" className="flex flex-col items-center gap-3 rounded-lg border-[1.5px] border-[#E0E0E0] bg-white p-8 text-center text-base">
            <p className="text-[#CF0202]">{sectionQuery.error instanceof Error && sectionQuery.error.message ? sectionQuery.error.message : t("pricingManager.error", "Could not load prices.")}</p>
            <Button type="button" variant="outline" onClick={() => sectionQuery.refetch()} data-testid="pm-retry">
              {t("pricingManager.retry", "Try again")}
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div data-testid="pm-empty" className="rounded-lg border-[1.5px] border-dashed border-[#E0E0E0] bg-white p-8 text-center text-base text-gray-700">
            {search
              ? t("pricingManager.emptySearch", "No records match \"{{search}}\".", { search })
              : t("pricingManager.empty", "No records in this section have prices to edit.")}
          </div>
        ) : section === "repeat_stages" ? (
          <RepeatStagesTable rows={rows} scope={scope} canEdit={canEdit} isFetching={sectionQuery.isFetching} draftVersion={draft?.version} />
        ) : (
          <SectionTable
            section={section}
            rows={rows}
            scope={scope}
            canEdit={canEdit}
            isFetching={sectionQuery.isFetching}
            hiddenTabs={hiddenTabs}
            selected={selected}
            onToggleSelected={toggleSelected}
            onToggleAll={(checked) => setSelected(checked ? new Set(rows.map((r) => r.record.id)) : new Set())}
            expanded={expanded}
            onToggleExpanded={toggleExpanded}
            detailTabs={detailTabs}
            onDetailTab={(id, tab) => setDetailTabs((prev) => ({ ...prev, [id]: tab }))}
            sort={sort}
            onSort={onSort}
            onCommit={edits.onCommit}
            onClearOverride={edits.onClearOverride}
            onUndoDraft={edits.onUndoDraft}
            renderFieldExtra={renderFieldExtra}
            highlightRecordId={highlightId}
          />
        )}

        {pagination && pagination.last_page > 1 ? (
          <div className="flex items-center justify-between gap-3 text-base text-gray-700" data-testid="pm-pagination">
            <span>
              {t("pricingManager.pagination.range", "Showing {{from}}-{{to}} of {{total}}", {
                from: pagination.from ?? 0,
                to: pagination.to ?? 0,
                total: pagination.total,
              })}
            </span>
            <div className="flex items-center gap-2">
              <Button type="button" variant="secondary" disabled={pagination.current_page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} data-testid="pm-prev-page">
                {t("pricingManager.pagination.previous", "Previous")}
              </Button>
              <span>
                {t("pricingManager.pagination.page", "Page {{page}} of {{last}}", { page: pagination.current_page, last: pagination.last_page })}
              </span>
              <Button type="button" variant="secondary" disabled={pagination.current_page >= pagination.last_page} onClick={() => setPage((p) => p + 1)} data-testid="pm-next-page">
                {t("pricingManager.pagination.next", "Next")}
              </Button>
            </div>
          </div>
        ) : null}
      </main>

      {canEdit ? <ApplyChangesButton count={draft?.entries_count ?? 0} onClick={() => setReviewOpen(true)} /> : null}
      <ReviewModal open={reviewOpen} onOpenChange={setReviewOpen} timeZone={timeZone} canEdit={canEdit} />
      <PublicationsModal open={pubsOpen} onOpenChange={setPubsOpen} timeZone={timeZone} canEdit={canEdit} />
      <ManageGroupsModal open={groupsOpen} onOpenChange={setGroupsOpen} canEdit={canEdit} initialGroupId={scope.type === "group" ? scope.id : null} />

      {canEdit ? (
        <BulkAdjustModal
          open={bulkOpen}
          onOpenChange={setBulkOpen}
          section={section}
          scope={scope}
          rows={selectedRows}
          hiddenTabs={hiddenTabs}
          onApplied={() => setSelected(new Set())}
        />
      ) : null}
    </div>
  )
}
