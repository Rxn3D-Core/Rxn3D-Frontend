"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { usePathname, useRouter, useSearchParams } from "next/navigation"
import { BadgeDollarSign, ChevronsDownUp, ChevronsUpDown, Layers, Loader2, Search, ShieldAlert, SlidersHorizontal, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ApplyChangesButton } from "@/components/pricing-manager/apply-changes-button"
import { BulkAdjustModal } from "@/components/pricing-manager/bulk-adjust-modal"
import { ManageGroupsModal } from "@/components/pricing-manager/manage-groups-modal"
import { RequiredAddonCheckbox } from "@/components/pricing-manager/required-addon-checkbox"
import { RepeatStagesTable } from "@/components/pricing-manager/repeat-stages-table"
import { PublicationsModal } from "@/components/pricing-manager/publications-modal"
import { ReviewModal } from "@/components/pricing-manager/review-modal"
import { nextSort } from "@/components/pricing-manager/sort-head"
import { ScopePicker } from "@/components/pricing-manager/scope-picker"
import { SectionNav } from "@/components/pricing-manager/section-nav"
import { SectionTable } from "@/components/pricing-manager/section-table"
import { useAuth } from "@/contexts/auth-context"
import { useInvoicingSettings } from "@/hooks/use-invoicing-settings"
import { usePricingBatches, usePricingDraft, usePricingReview, usePricingSection, useRequiredAddons } from "@/hooks/use-pricing-manager"
import { usePricingEdits } from "@/hooks/use-pricing-edits"
import { getCustomerId } from "@/lib/dashboard-widgets"
import { pricingManagerAccess } from "@/lib/pricing-manager/access"
import { requiredFieldFor, rowHasDetail, STAGE_ONLY_TABS } from "@/lib/pricing-manager/fields"
import { PRICING_MANAGER_PATH, parseSection, sectionsForView, type InvoiceView } from "@/lib/pricing-manager/sections"
import { useViewerTimeZone } from "@/lib/timezone/use-viewer-time-zone"
import { isPricingManagerDisabled, isPricingManagerForbidden } from "@/services/pricing-manager-service"
import type { PmField, PmRow, PmScope, PmSectionId, PmSortKey } from "@/types/pricing-manager"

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
  const { user, isSuperadmin, isActingAsLabAdmin, hasPermission, isLoading: authLoading } = useAuth()

  const access = pricingManagerAccess({ fullAccess: isSuperadmin || isActingAsLabAdmin, hasPermission })
  const canEdit = access === "edit"

  // The view follows the lab's invoicing setting (Lab profile > Invoicing): stage based labs see every section,
  // product based labs do not see the stage-only sections and tabs. There is no switch. While the setting loads
  // or fails to load the stage view is shown, the same as the product form. InvoiceModeBanner stays in the code.
  const customerId = useMemo(() => getCustomerId(user), [user])
  const invoicingSettings = useInvoicingSettings(typeof customerId === "number" && customerId > 0 ? customerId : null)
  const invoiceView: InvoiceView = invoicingSettings.data?.invoicing_mode === "product" ? "product" : "stage"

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
  const [subcategory, setSubcategory] = useState("")
  const [status, setStatus] = useState("")
  // "" = the section's own order (stages by sequence, the rest by name); a header click goes ascending, descending, back.
  const [sort, setSort] = useState("")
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
    setSubcategory("")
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

  const query = { scope, search, category, subcategory, status, sort, page, per_page: perPage }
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

  const subcategories = useMemo(() => {
    if (meta?.subcategories?.length) return meta.subcategories
    return [...new Set(rows.map((r) => r.record.subcategory).filter((c): c is string => !!c))].sort()
  }, [meta, rows])

  // Bring the highlighted row into view once its page has loaded.
  const highlightedLoaded = highlightId !== null && rows.some((r) => r.record.id === highlightId)
  useEffect(() => {
    if (highlightedLoaded) document.querySelector(`[data-testid="pm-row-${highlightId}"]`)?.scrollIntoView({ block: "center" })
  }, [highlightedLoaded, highlightId])

  const expandableIds = rows.filter((r) => rowHasDetail(r, hiddenTabs)).map((r) => r.record.id)
  const allExpanded = expandableIds.length > 0 && expandableIds.every((id) => expanded.has(id))
  const selectedRows = rows.filter((r) => selected.has(r.record.id))

  const onSort = (column: PmSortKey) => {
    setSort((prev) => nextSort(prev, column))
    setPage(1)
  }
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
    <div className="flex h-full min-h-0 flex-col bg-white" data-testid="pricing-manager-page">
        <header className="flex flex-col gap-2 border-b border-gray-200 bg-gray-50/50 px-6 py-4 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-3">
            <span aria-hidden="true" className="rounded-lg bg-[#1162a8] p-2 text-white">
              <BadgeDollarSign className="h-5 w-5" />
            </span>
            <div>
            <h1 className="text-xl font-semibold text-gray-900" data-testid="pm-title">
              {t("pricingManager.title", "Pricing Manager")}
            </h1>
            <p className="text-base text-gray-500">
              {t("pricingManager.subtitle", "Manage lab prices and connection exceptions")}
            </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {!canEdit ? (
              <span data-testid="pm-view-only" className="rounded-full bg-gray-100 px-3 py-1 text-base font-medium text-gray-800">
                {t("pricingManager.viewOnly", "View only")}
              </span>
            ) : null}
            {batchesQuery.data && batchesQuery.data.length > 0 ? (
              <Button type="button" variant="outline" className="h-9 text-base" onClick={() => setPubsOpen(true)} data-testid="pm-publications-open">
                <Layers className="mr-2 h-5 w-5" aria-hidden="true" />
                {t("pricingManager.publications.open", "Publications: {{count}}", { count: batchesQuery.data.length })}
              </Button>
            ) : null}
            {/* Only shown when there is something to publish; the log lives in the side menu. */}
            {draft && draft.entries_count > 0 ? (
              <span data-testid="pm-draft-indicator" className="whitespace-nowrap rounded-full bg-[#FFF1D6] px-3 py-1 text-base font-medium text-[#8A5200]">
                {t("pricingManager.draft.count", "Unpublished draft changes: {{count}}", { count: draft.entries_count })}
              </span>
            ) : null}
          </div>
        </header>
      <SectionNav sections={visibleSections} active={section} onSelect={(id) => setUrl({ section: id })} />

      <main className="flex min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-y-auto px-4 py-4 sm:px-6 [&>*]:shrink-0">
        {scope.type !== "lab" ? (
          <div className="flex flex-wrap items-center gap-3" data-testid="pm-scope-bar">
            <ScopePicker scope={scope} onPick={(next) => setUrl({ scope: next })} onManageGroups={() => setGroupsOpen(true)} />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-base text-gray-700" data-testid="pm-filters">
          <span className="font-medium">{t("pricingManager.filters.status", "Status")}</span>
          <Select
            value={status || ALL}
            onValueChange={(v) => {
              setStatus(v === ALL ? "" : v)
              setPage(1)
            }}
          >
            <SelectTrigger data-testid="pm-status-filter" aria-label={t("pricingManager.filters.status", "Status")} className="h-9 w-24 text-base">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL} className="text-base">
                {t("pricingManager.filters.allStatuses", "All")}
              </SelectItem>
              <SelectItem value="Active" className="text-base">
                {t("pricingManager.filters.active", "Active")}
              </SelectItem>
              <SelectItem value="Inactive" className="text-base">
                {t("pricingManager.filters.inactive", "Inactive")}
              </SelectItem>
            </SelectContent>
          </Select>

          {categories.length > 0 ? (
            <>
              <span className="font-medium">{t("pricingManager.filters.category", "Category")}</span>
              <Select
                value={category || ALL}
                onValueChange={(v) => {
                  setCategory(v === ALL ? "" : v)
                  // The subcategory list follows the category, so a subcategory picked earlier may no longer belong to it.
                  setSubcategory("")
                  setPage(1)
                }}
              >
                <SelectTrigger data-testid="pm-category-filter" aria-label={t("pricingManager.filters.category", "Category")} className="h-9 w-48 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL} className="text-base">
                    {t("pricingManager.filters.allCategories", "All Categories")}
                  </SelectItem>
                  {categories.map((c) => (
                    <SelectItem key={c} value={c} className="text-base">
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : null}

          {subcategories.length > 0 ? (
            <>
              <span className="font-medium">{t("pricingManager.filters.subcategory", "Subcategory")}</span>
              <Select
                value={subcategory || ALL}
                onValueChange={(v) => {
                  setSubcategory(v === ALL ? "" : v)
                  setPage(1)
                }}
              >
                <SelectTrigger data-testid="pm-subcategory-filter" aria-label={t("pricingManager.filters.subcategory", "Subcategory")} className="h-9 w-48 text-base">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL} className="text-base">
                    {t("pricingManager.filters.allSubcategories", "All Subcategories")}
                  </SelectItem>
                  {subcategories.map((c) => (
                    <SelectItem key={c} value={c} className="text-base">
                      {c}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          ) : null}

          <div className="ml-auto flex flex-wrap items-center gap-2">
            {canEdit && section !== "repeat_stages" && selected.size > 0 ? (
              <Button type="button" variant="outline" className="h-9 text-base" onClick={() => setBulkOpen(true)} data-testid="pm-bulk-open">
                <SlidersHorizontal className="mr-2 h-4 w-4" aria-hidden="true" />
                {t("pricingManager.bulk.open", "Bulk adjust")} ({selected.size})
              </Button>
            ) : null}
            {section !== "repeat_stages" && expandableIds.length > 0 ? (
              // One toggle instead of two buttons: it offers whichever action makes sense now.
              <Button
                type="button"
                variant="outline"
                className="h-9 text-base"
                onClick={() => setExpanded(allExpanded ? new Set() : new Set(expandableIds))}
                data-testid={allExpanded ? "pm-collapse-all" : "pm-expand-all"}
              >
                {allExpanded ? <ChevronsDownUp className="mr-2 h-4 w-4" aria-hidden="true" /> : <ChevronsUpDown className="mr-2 h-4 w-4" aria-hidden="true" />}
                {allExpanded ? t("pricingManager.filters.collapseAll", "Collapse All") : t("pricingManager.filters.expandAll", "Expand All")}
              </Button>
            ) : null}
            <span className="relative min-w-[220px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
              <input
                type="search"
                value={searchText}
                onChange={(e) => {
                  setSearchText(e.target.value)
                  setPage(1)
                }}
                placeholder={t("pricingManager.filters.searchPlaceholder", "Search name or code...")}
                aria-label={t("pricingManager.filters.search", "Search")}
                data-testid="pm-search"
                className="h-10 w-full rounded-md border border-gray-300 bg-white pl-10 pr-3 text-base focus:border-[#1162a8] focus:outline-none focus:ring-1 focus:ring-[#1162a8]"
              />
            </span>
          </div>
        </div>

        {search || category || subcategory || status ? (
          <div className="flex flex-wrap items-center gap-2 text-base text-gray-700">
            <button
              type="button"
              data-testid="pm-clear-filters"
              onClick={() => {
                setSearchText("")
                setSearch("")
                setCategory("")
                setSubcategory("")
                setStatus("")
              }}
              className="inline-flex min-h-[36px] items-center gap-1 rounded-md px-2 text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
            >
              <X className="h-4 w-4" aria-hidden="true" />
              {t("pricingManager.filters.clear", "Clear filters")}
            </button>
          </div>
        ) : null}

        {!scopeChosen ? (
          <div data-testid="pm-choose-scope" className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center text-base text-gray-700">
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
          <div data-testid="pm-disabled" role="status" className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center text-base text-gray-700">
            {t("pricingManager.disabled", "The Pricing Manager is not turned on for your lab yet.")}
          </div>
        ) : sectionQuery.isError ? (
          <div data-testid="pm-error" role="alert" className="flex flex-col items-center gap-3 rounded-lg border border-gray-200 bg-white p-8 text-center text-base">
            <p className="text-[#CF0202]">{sectionQuery.error instanceof Error && sectionQuery.error.message ? sectionQuery.error.message : t("pricingManager.error", "Could not load prices.")}</p>
            <Button type="button" variant="outline" onClick={() => sectionQuery.refetch()} data-testid="pm-retry">
              {t("pricingManager.retry", "Try again")}
            </Button>
          </div>
        ) : rows.length === 0 ? (
          <div data-testid="pm-empty" className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center text-base text-gray-700">
            {search
              ? t("pricingManager.emptySearch", "No records match \"{{search}}\".", { search })
              : t("pricingManager.empty", "No records in this section have prices to edit.")}
          </div>
        ) : section === "repeat_stages" ? (
          <RepeatStagesTable rows={rows} scope={scope} canEdit={canEdit} isFetching={sectionQuery.isFetching} draftVersion={draft?.version} sort={sort} onSort={onSort} />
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

        {pagination && rows.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 text-base text-gray-700" data-testid="pm-pagination">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="flex items-center gap-2">
                <span className="font-medium">{t("pricingManager.filters.show", "Show")}</span>
                <Select
                  value={String(perPage)}
                  onValueChange={(v) => {
                    setPerPage(Number(v))
                    setPage(1)
                  }}
                >
                  <SelectTrigger data-testid="pm-per-page" aria-label={t("pricingManager.filters.perPage", "Rows per page")} className="h-9 w-20 text-base">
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
                <span className="font-medium">{t("pricingManager.filters.entries", "entries")}</span>
              </span>
              <span>
                {t("pricingManager.pagination.range", "Showing {{from}}-{{to}} of {{total}}", {
                  from: pagination.from ?? 0,
                  to: pagination.to ?? 0,
                  total: pagination.total,
                })}
              </span>
            </div>
            {pagination.last_page > 1 ? (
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
            ) : null}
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
