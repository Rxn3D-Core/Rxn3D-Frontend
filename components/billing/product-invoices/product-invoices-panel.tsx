"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useTranslation } from "react-i18next"
import { format } from "date-fns"
import type { DateRange } from "react-day-picker"
import {
  Calendar as CalendarIcon,
  Check,
  CheckCircle,
  Download,
  Eye,
  FileText,
  Filter,
  Loader2,
  Lock,
  Pencil,
  RotateCcw,
  Search,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Calendar } from "@/components/ui/calendar"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { ChargeManagementAdvancedFiltersPanel, type FilterChip } from "@/components/billing/charge-management-advanced-filters-panel"
import { ChargeSortableHeader } from "@/components/billing/charge-sortable-header"
import { useConnectedOffices } from "@/hooks/use-connected-offices"
import { useToast } from "@/hooks/use-toast"
import {
  CHARGE_MANAGEMENT_DEFAULT_SORT_BY,
  CHARGE_MANAGEMENT_DEFAULT_SORT_DIRECTION,
  CHARGE_MANAGEMENT_PER_PAGE,
  CHARGE_MANAGEMENT_PER_PAGE_OPTIONS,
  type ChargeManagementPerPage,
  type ChargeManagementSortBy,
  type ChargeManagementSortDirection,
} from "@/lib/charge-management-preferences"
import { chargeRowClass, chargeStatusBadgeClass, formatChargeMoney } from "@/lib/billing/charge-row-format"
import {
  productInvoiceDateRange,
  productInvoiceToRows,
  type ProductChargeRow,
  type ProductInvoiceDatePreset,
} from "@/lib/billing/product-invoice-rows"
import { isProductInvoiceEditable, resolveStatementSelection } from "@/lib/product-invoicing"
import { openBlobInNewTab } from "@/lib/open-pdf-from-base64"
import { buildVirtualSlipV2Path } from "@/lib/virtual-slip-routes"
import { useGenerateStatementMutation } from "@/lib/redux/api/billingApi"
import {
  productInvoiceErrorMessage,
  useDownloadProductInvoicePdfMutation,
  useListProductInvoicesQuery,
  useRegenerateProductInvoiceMutation,
  useUpdateProductInvoiceStatusMutation,
} from "@/lib/redux/api/productInvoiceApi"
import type { ArchType, ProductInvoiceListItem } from "@/types/product-invoicing"
import { ProductInvoiceDetailDialog } from "./product-invoice-detail-dialog"

/** Same date choices as the Slip invoices tab, plus "All dates" (product invoices are far fewer). */
const DATE_PRESETS: { value: ProductInvoiceDatePreset; key: string; fallback: string }[] = [
  { value: "all", key: "productInvoicing.table.datePreset.all", fallback: "All dates" },
  { value: "today", key: "chargeManagement.dateToday", fallback: "Today" },
  { value: "yesterday", key: "chargeManagement.dateYesterday", fallback: "Yesterday" },
  { value: "this_week", key: "chargeManagement.dateThisWeek", fallback: "This Week" },
  { value: "last_week", key: "chargeManagement.dateLastWeek", fallback: "Last Week" },
  { value: "this_month", key: "chargeManagement.dateThisMonth", fallback: "This Month" },
  { value: "last_month", key: "chargeManagement.dateLastMonth", fallback: "Last month" },
  { value: "this_year", key: "chargeManagement.dateThisYear", fallback: "This Year" },
  { value: "last_year", key: "chargeManagement.dateLastYear", fallback: "Last year" },
  { value: "custom", key: "chargeManagement.dateCustom", fallback: "Custom" },
]
/** Same billing status choices as the Slip invoices tab (the ones a product invoice can have). */
const STATUS_OPTIONS = [
  { value: "pending", key: "chargeManagement.statusUnbilled", fallback: "Unbilled" },
  { value: "checked", key: "chargeManagement.statusChecked", fallback: "Checked" },
  { value: "billed", key: "chargeManagement.statusBilled", fallback: "Billed" },
  { value: "paid", key: "chargeManagement.statusPaid", fallback: "Paid" },
  { value: "overdue", key: "chargeManagement.statusOverdue", fallback: "Overdue" },
]

function parseDateInput(value: string): Date | undefined {
  if (!value) return undefined
  const date = new Date(`${value}T12:00:00`)
  return Number.isNaN(date.getTime()) ? undefined : date
}

function formatToolbarDateRange(range: DateRange | undefined): string {
  if (!range?.from) return "Select date range"
  if (!range.to) return format(range.from, "MMM d, yyyy")
  return `${format(range.from, "MMM d, yyyy")} - ${format(range.to, "MMM d, yyyy")}`
}

function formatSummaryMoney(value: string | number | undefined): string {
  const n = Number(value)
  if (!Number.isFinite(n)) return "—"
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" })
}

/** Same header cell style as the slip listing. */
const TH = "h-9 px-1.5 py-2 text-center text-[11px] font-semibold text-gray-700 whitespace-nowrap"
const TD = "px-1.5 py-1.5 text-xs text-gray-900"

interface Props {
  /** `{ lab_id }` for lab users, `{ office_id }` for office users (same scope as the stage invoice list). */
  scope: { lab_id?: number; office_id?: number }
}

/**
 * RXN-90: Charge Management list of product invoices (one per case and arch), laid out like the slip listing:
 * same columns, row tint, status badges and row actions, with product-invoice line prices in the
 * invoice view. One row per product when the API sends product blocks.
 */
export function ProductInvoicesPanel({ scope }: Props) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const isLab = scope.lab_id != null
  const [searchInput, setSearchInput] = useState("")
  const [search, setSearch] = useState("")
  const [status, setStatus] = useState<string>("all")
  const [arch, setArch] = useState<string>("all")
  const [datePreset, setDatePreset] = useState<ProductInvoiceDatePreset>("all")
  const [dateFrom, setDateFrom] = useState("")
  const [dateTo, setDateTo] = useState("")
  const [customDateRangeOpen, setCustomDateRangeOpen] = useState(false)
  const [officeFilter, setOfficeFilter] = useState("all")
  const [perPage, setPerPage] = useState<ChargeManagementPerPage>(CHARGE_MANAGEMENT_PER_PAGE)
  const [sortBy, setSortBy] = useState<ChargeManagementSortBy>(CHARGE_MANAGEMENT_DEFAULT_SORT_BY)
  const [sortDirection, setSortDirection] = useState<ChargeManagementSortDirection>(CHARGE_MANAGEMENT_DEFAULT_SORT_DIRECTION)
  const [showAdvancedFilters, setShowAdvancedFilters] = useState(false)
  const [advCategoryId, setAdvCategoryId] = useState<number | null>(null)
  const [advSubcategoryId, setAdvSubcategoryId] = useState<number | null>(null)
  const [advProductId, setAdvProductId] = useState<number | null>(null)
  const [advStageId, setAdvStageId] = useState<number | null>(null)
  const [advAttachment, setAdvAttachment] = useState<"all" | "yes" | "no">("all")
  const [showCasesWithAddon, setShowCasesWithAddon] = useState(false)
  const [showOnlyChecked, setShowOnlyChecked] = useState(false)
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Record<number, ProductInvoiceListItem>>({})
  const [openId, setOpenId] = useState<number | null>(null)
  const [busy, setBusy] = useState<{ id: number; action: string } | null>(null)
  const [lastStatementId, setLastStatementId] = useState<number | null>(null)
  const [generateStatement, generateState] = useGenerateStatementMutation()
  const [updateStatus] = useUpdateProductInvoiceStatusMutation()
  const [regenerate] = useRegenerateProductInvoiceMutation()
  const [downloadPdf] = useDownloadProductInvoicePdfMutation()

  useEffect(() => {
    const timer = setTimeout(() => {
      setSearch(searchInput.trim())
      setPage(1)
    }, 400)
    return () => clearTimeout(timer)
  }, [searchInput])

  const { officesAsLabs, isLoading: officesLoading } = useConnectedOffices({
    enabled: isLab && typeof window !== "undefined" && !!localStorage.getItem("token"),
    includeOnHold: true,
  })
  const officeFilterOptions = useMemo(
    () => [
      { value: "all", label: t("chargeManagement.allOffices", { defaultValue: "All offices" }) },
      ...officesAsLabs.map((o) => ({ value: String(o.id), label: o.name })),
    ],
    [officesAsLabs, t],
  )

  const selectedCustomDateRange = useMemo<DateRange | undefined>(() => {
    const from = parseDateInput(dateFrom)
    const to = parseDateInput(dateTo)
    if (!from && !to) return undefined
    return { from, to: to ?? from }
  }, [dateFrom, dateTo])

  const handleCustomDateRangeSelect = useCallback((range: DateRange | undefined) => {
    setPage(1)
    if (!range?.from) {
      setDateFrom("")
      setDateTo("")
      return
    }
    setDateFrom(format(range.from, "yyyy-MM-dd"))
    setDateTo(range.to ? format(range.to, "yyyy-MM-dd") : "")
    if (range.to) setCustomDateRangeOpen(false)
  }, [])

  const params = useMemo(
    () => ({
      ...scope,
      ...(officeFilter !== "all" ? { office_id: Number(officeFilter) } : {}),
      ...(datePreset === "custom"
        ? { date_from: dateFrom || undefined, date_to: dateTo || undefined }
        : productInvoiceDateRange(datePreset)),
      search: search || undefined,
      status: showOnlyChecked ? "checked" : status === "all" ? undefined : status,
      arch: arch === "all" ? undefined : (arch as ArchType),
      category_id: advCategoryId ?? undefined,
      subcategory_id: advSubcategoryId ?? undefined,
      product_id: advProductId ?? undefined,
      stage_id: advStageId ?? undefined,
      has_attachment: advAttachment === "all" ? undefined : advAttachment === "yes",
      has_addon: showCasesWithAddon ? true : undefined,
      sort_by: sortBy,
      sort_direction: sortDirection,
      per_page: perPage,
      page,
    }),
    [
      scope, officeFilter, datePreset, dateFrom, dateTo, search, status, showOnlyChecked, arch, advCategoryId, advSubcategoryId,
      advProductId, advStageId, advAttachment, showCasesWithAddon, sortBy, sortDirection, perPage, page,
    ],
  )
  const { data, isFetching, isError, refetch } = useListProductInvoicesQuery(params, {
    skip: scope.lab_id == null && scope.office_id == null,
    refetchOnMountOrArgChange: true,
  })
  const invoices = data?.data ?? []
  const pagination = data?.pagination
  const invoicesById = useMemo(() => new Map(invoices.map((inv) => [inv.id, inv])), [invoices])
  const rows = useMemo(() => invoices.flatMap(productInvoiceToRows), [invoices])
  const selectedInvoices = Object.values(selected)
  const selectable = invoices.filter((inv) => !inv.on_statement)
  const allSelected = selectable.length > 0 && selectable.every((inv) => selected[inv.id])
  const selectedGross = rows.filter((r) => selected[r.invoiceId]).reduce((sum, r) => sum + r.grossValue, 0)

  const toggleInvoice = (inv: ProductInvoiceListItem | undefined, checked: boolean) => {
    if (!inv) return
    setSelected((prev) => {
      const next = { ...prev }
      if (checked) next[inv.id] = inv
      else delete next[inv.id]
      return next
    })
  }

  const toggleAll = (checked: boolean) =>
    setSelected(checked ? Object.fromEntries(selectable.map((inv) => [inv.id, inv])) : {})

  const summary = data?.summary

  const handleSort = useCallback(
    (key: ChargeManagementSortBy) => {
      if (sortBy === key) {
        setSortDirection((dir) => (dir === "asc" ? "desc" : "asc"))
      } else {
        setSortBy(key)
        setSortDirection(key === "due_date" ? "desc" : "asc")
      }
      setPage(1)
    },
    [sortBy],
  )

  const clearAllFilters = useCallback(() => {
    setAdvCategoryId(null)
    setAdvSubcategoryId(null)
    setAdvProductId(null)
    setAdvStageId(null)
    setAdvAttachment("all")
    setShowCasesWithAddon(false)
    setShowOnlyChecked(false)
    setStatus("all")
    setArch("all")
    setDatePreset("all")
    setDateFrom("")
    setDateTo("")
    setOfficeFilter("all")
    setSearchInput("")
    setShowAdvancedFilters(false)
    setPage(1)
  }, [])

  const filterChips = useMemo((): FilterChip[] => {
    const chip = (id: string, label: string, onRemove: () => void): FilterChip => ({
      id,
      label,
      onRemove: () => {
        onRemove()
        setPage(1)
      },
    })
    const chips: FilterChip[] = []
    if (advCategoryId != null) chips.push(chip("category", `Category #${advCategoryId}`, () => setAdvCategoryId(null)))
    if (advSubcategoryId != null) chips.push(chip("subcategory", `Subcategory #${advSubcategoryId}`, () => setAdvSubcategoryId(null)))
    if (advProductId != null) chips.push(chip("product", `Product #${advProductId}`, () => setAdvProductId(null)))
    if (advStageId != null) chips.push(chip("stage", `Stage #${advStageId}`, () => setAdvStageId(null)))
    if (advAttachment !== "all") {
      chips.push(chip("attachment", advAttachment === "yes" ? "With attachment" : "No attachment", () => setAdvAttachment("all")))
    }
    if (showCasesWithAddon) chips.push(chip("addon", "With add-on", () => setShowCasesWithAddon(false)))
    if (showOnlyChecked) chips.push(chip("checked", "Checked only", () => setShowOnlyChecked(false)))
    return chips
  }, [advCategoryId, advSubcategoryId, advProductId, advStageId, advAttachment, showCasesWithAddon, showOnlyChecked])

  const selectedAllChecked = selectedInvoices.length > 0 && selectedInvoices.every((inv) => inv.status.toLowerCase() === "checked")
  const [bulkBusy, setBulkBusy] = useState(false)

  /** Mark the selected invoices Checked, or back to Pending when all of them are already checked. */
  const handleBulkChecked = async () => {
    const next = selectedAllChecked ? "pending" : "checked"
    const targets = selectedInvoices.filter((inv) => isProductInvoiceEditable(inv))
    if (targets.length === 0) return
    setBulkBusy(true)
    try {
      const results = await Promise.allSettled(targets.map((inv) => updateStatus({ id: inv.id, status: next }).unwrap()))
      if (results.some((r) => r.status === "rejected")) {
        fail((results.find((r) => r.status === "rejected") as PromiseRejectedResult).reason, "productInvoicing.detail.statusFailed")
      }
      setSelected({})
    } finally {
      setBulkBusy(false)
    }
  }

  const fail = (error: unknown, key: string) =>
    toast({ title: t(key), description: productInvoiceErrorMessage(error, ""), variant: "destructive" })

  const run = async (row: ProductChargeRow, action: string, fn: () => Promise<unknown>) => {
    setBusy({ id: row.invoiceId, action })
    try {
      await fn()
    } finally {
      setBusy(null)
    }
  }

  const handleToggleChecked = (row: ProductChargeRow) =>
    run(row, "check", async () => {
      const next = row.rawStatus.toLowerCase() === "checked" ? "pending" : "checked"
      try {
        await updateStatus({ id: row.invoiceId, status: next }).unwrap()
      } catch (error) {
        fail(error, "productInvoicing.detail.statusFailed")
      }
    })

  const handleRegenerate = (row: ProductChargeRow) => {
    const confirmText = row.priceLocked
      ? t("priceLock.regenerateBody", "The lines are rebuilt from the slip. The prices locked on this invoice stay as they are: price changes made since do not apply. The invoice number stays the same.")
      : t("productInvoicing.detail.regenerateConfirmBody")
    if (!window.confirm(confirmText)) return
    void run(row, "regenerate", async () => {
      try {
        await regenerate(row.invoiceId).unwrap()
        toast({ title: t("productInvoicing.detail.regenerated") })
      } catch (error) {
        fail(error, "productInvoicing.detail.regenerateFailed")
      }
    })
  }

  /** View opens the PDF in a tab (opened synchronously so it is not blocked as a popup); download saves it. */
  const handlePdf = (row: ProductChargeRow, mode: "view" | "download") => {
    const win = mode === "view" ? window.open("", "_blank") : null
    void run(row, mode, async () => {
      try {
        const blob = await downloadPdf(row.invoiceId).unwrap()
        if (mode === "view" && !win && openBlobInNewTab(blob)) return
        const url = URL.createObjectURL(blob)
        if (win) {
          win.location.href = url
        } else {
          const a = document.createElement("a")
          a.href = url
          a.download = `${row.invoiceNumber}.pdf`
          a.click()
        }
        window.setTimeout(() => URL.revokeObjectURL(url), 180_000)
      } catch (error) {
        win?.close()
        fail(error, "productInvoicing.detail.pdfFailed")
      }
    })
  }

  const handleGenerateStatement = async () => {
    const result = resolveStatementSelection(selectedInvoices)
    if ("error" in result) {
      toast({ title: t(`productInvoicing.list.selection.${result.error}`), variant: "destructive" })
      return
    }
    try {
      const response = await generateStatement({
        product_invoice_ids: selectedInvoices.map((r) => r.id),
        office_id: result.officeId,
        direction: "outgoing",
      }).unwrap()
      setSelected({})
      setLastStatementId(response?.data?.id ?? null)
      toast({ title: t("productInvoicing.list.statementCreated") })
      void refetch()
    } catch (error) {
      fail(error, "productInvoicing.list.statementFailed")
    }
  }

  const archLabel = (value: string) => t(`productInvoicing.arch.${value}`, { defaultValue: value })
  const isBusy = (row: ProductChargeRow, action: string) => busy?.id === row.invoiceId && busy.action === action

  const renderActions = (row: ProductChargeRow) => {
    const inv = invoicesById.get(row.invoiceId)
    const editable = !!inv && isLab && isProductInvoiceEditable(inv)
    const checked = row.rawStatus.toLowerCase() === "checked"
    const canToggleCheck = isLab && !row.onStatement && (checked || row.rawStatus.toLowerCase() === "pending")
    const icon = (action: string, Icon: typeof Pencil) =>
      isBusy(row, action) ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Icon className="h-3.5 w-3.5" />
    return (
      <div className="flex items-center gap-0" data-testid={`product-invoices-row-${row.invoiceId}-actions`}>
        <Button
          variant="ghost" size="icon" type="button"
          className="h-7 w-7 text-gray-700 hover:text-gray-900"
          title={t("productInvoicing.table.actions.edit")}
          aria-label={t("productInvoicing.table.actions.edit")}
          onClick={() => setOpenId(row.invoiceId)}
          data-testid={`product-invoices-row-${row.invoiceId}-edit`}
        >
          <Pencil className="h-3.5 w-3.5" />
        </Button>
        {isLab && (
          <Button
            variant="ghost" size="icon" type="button"
            className={`h-7 w-7 disabled:opacity-50 ${checked ? "text-green-600 hover:text-green-700" : "text-gray-400 hover:text-gray-500"}`}
            disabled={!canToggleCheck || !!busy}
            title={checked ? t("productInvoicing.table.actions.uncheck") : t("productInvoicing.table.actions.check")}
            aria-label={checked ? t("productInvoicing.table.actions.uncheck") : t("productInvoicing.table.actions.check")}
            onClick={() => void handleToggleChecked(row)}
            data-testid={`product-invoices-row-${row.invoiceId}-check`}
          >
            {icon("check", Check)}
          </Button>
        )}
        {row.priceLocked && (
          <span
            className="inline-flex h-7 w-7 items-center justify-center text-[#0B4A82]"
            title={t("priceLock.rowTitle", "Price locked. Price changes made later do not change this invoice.")}
            role="img"
            aria-label={t("priceLock.label", "Price locked")}
            data-testid={`product-invoices-row-${row.invoiceId}-price-lock`}
          >
            <Lock className="h-3.5 w-3.5" />
          </span>
        )}
        {isLab && (
          <Button
            variant="ghost" size="icon" type="button"
            className="h-7 w-7 text-amber-700 hover:text-amber-900 disabled:opacity-50"
            disabled={!editable || !!busy}
            title={row.priceLocked ? t("priceLock.regenerateTitle", "Regenerate (keeps the locked prices)") : t("productInvoicing.detail.regenerate")}
            aria-label={t("productInvoicing.detail.regenerate")}
            onClick={() => handleRegenerate(row)}
            data-testid={`product-invoices-row-${row.invoiceId}-regenerate`}
          >
            {icon("regenerate", RotateCcw)}
          </Button>
        )}
        <Button
          variant="ghost" size="icon" type="button"
          className="h-7 w-7 text-blue-600 hover:text-blue-800 disabled:opacity-50"
          disabled={!row.slipId}
          title={t("productInvoicing.table.actions.viewSlip")}
          aria-label={t("productInvoicing.table.actions.viewSlip")}
          onClick={() => row.slipId && window.open(buildVirtualSlipV2Path(row.caseId, row.slipId), "_blank", "noopener,noreferrer")}
          data-testid={`product-invoices-row-${row.invoiceId}-slip`}
        >
          <Eye className="h-3.5 w-3.5" />
        </Button>
        <Button
          variant="ghost" size="icon" type="button"
          className="h-7 w-7 text-amber-600 hover:text-amber-800"
          disabled={!!busy}
          title={t("productInvoicing.table.actions.viewInvoice")}
          aria-label={t("productInvoicing.table.actions.viewInvoice")}
          onClick={() => handlePdf(row, "view")}
          data-testid={`product-invoices-row-${row.invoiceId}-view`}
        >
          {icon("view", FileText)}
        </Button>
        <Button
          variant="ghost" size="icon" type="button"
          className="h-7 w-7 text-blue-600 hover:text-blue-800"
          disabled={!!busy}
          title={t("productInvoicing.detail.pdf")}
          aria-label={t("productInvoicing.detail.pdf")}
          onClick={() => handlePdf(row, "download")}
          data-testid={`product-invoices-row-${row.invoiceId}-pdf`}
        >
          {icon("download", Download)}
        </Button>
      </div>
    )
  }

  return (
    <div data-testid="product-invoices-panel">
      {(scope.lab_id != null || scope.office_id != null) && (
        <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2" data-testid="product-invoices-summary">
          <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <p className="mb-1 text-sm font-medium text-gray-600">{t("chargeManagement.statsTotalAmount", { defaultValue: "Total amount" })}</p>
            <p className="text-2xl font-bold tabular-nums text-gray-900" data-testid="product-invoices-summary-total">
              {isFetching && !summary ? "—" : formatSummaryMoney(summary?.total_amount)}
            </p>
          </div>
          <div className="rounded-lg border border-gray-200 bg-white p-4 shadow-sm">
            <p className="mb-1 text-sm font-medium text-gray-600">{t("chargeManagement.statsAverage", { defaultValue: "Average invoice" })}</p>
            <p className="text-2xl font-bold tabular-nums text-gray-900" data-testid="product-invoices-summary-average">
              {isFetching && !summary ? "—" : formatSummaryMoney(summary?.average_invoice_amount)}
            </p>
          </div>
        </div>
      )}

      <div className="mb-3 rounded-lg bg-white">
        <div className="px-4 py-2">
          <div className="flex min-w-0 flex-nowrap items-center gap-2 overflow-x-auto pb-0.5 md:gap-3 [-ms-overflow-style:none] [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5">
            <div className="relative min-w-[200px] max-w-xl flex-1 shrink-0">
              <Search className="pointer-events-none absolute left-3 top-1/2 z-10 h-4 w-4 -translate-y-1/2 transform text-gray-400" />
              <Input
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t("chargeManagement.mainSearchPlaceholder", { defaultValue: "Search by patient, office, doctor, case…" })}
                className="h-10 w-full min-w-0 pl-10 text-sm"
                data-testid="product-invoices-search"
              />
            </div>

            <Select value={datePreset} onValueChange={(v) => { setDatePreset(v as ProductInvoiceDatePreset); setPage(1) }}>
              <SelectTrigger
                className="h-10 w-[200px] shrink-0 bg-white text-sm focus:border-input focus:ring-0 focus:ring-offset-0"
                data-testid="product-invoices-date-filter"
                aria-label={t("productInvoicing.table.dateRange")}
              >
                <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-gray-400" />
                <SelectValue placeholder={t("chargeManagement.selectDateRange", { defaultValue: "Select date range" })} />
              </SelectTrigger>
              <SelectContent>
                {DATE_PRESETS.map((p) => (
                  <SelectItem key={p.value} value={p.value}>{t(p.key, { defaultValue: p.fallback })}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {datePreset === "custom" && (
              <Popover open={customDateRangeOpen} onOpenChange={setCustomDateRangeOpen}>
                <PopoverTrigger asChild>
                  <Button type="button" variant="outline" className="h-10 w-[280px] shrink-0 justify-start text-sm font-normal" data-testid="product-invoices-custom-range">
                    <CalendarIcon className="mr-2 h-4 w-4 shrink-0 text-gray-400" />
                    <span className="truncate">
                      {selectedCustomDateRange?.from
                        ? formatToolbarDateRange(selectedCustomDateRange)
                        : t("chargeManagement.selectDateRange", { defaultValue: "Select date range" })}
                    </span>
                  </Button>
                </PopoverTrigger>
                <PopoverContent className="w-auto p-0" align="start">
                  <Calendar
                    mode="range"
                    numberOfMonths={2}
                    defaultMonth={selectedCustomDateRange?.from}
                    selected={selectedCustomDateRange}
                    onSelect={handleCustomDateRangeSelect}
                    initialFocus
                  />
                </PopoverContent>
              </Popover>
            )}

            {isLab && (
              <SearchableSelect
                className="h-10 w-[240px] shrink-0 bg-white text-sm focus:border-input focus:ring-0 focus:ring-offset-0"
                value={officeFilter}
                onValueChange={(v) => { setOfficeFilter(v === "" ? "all" : v); setPage(1) }}
                disabled={officesLoading}
                placeholder={
                  officesLoading
                    ? t("chargeManagement.loadingOffices", { defaultValue: "Loading offices…" })
                    : t("chargeManagement.selectOfficeLab", { defaultValue: "Select Office/Lab" })
                }
                options={officeFilterOptions}
                emptyMessage={t("chargeManagement.noOfficesMatch", { defaultValue: "No offices found." })}
                searchPlaceholder={t("chargeManagement.searchOffices", { defaultValue: "Search offices…" })}
              />
            )}

            <Select value={showOnlyChecked ? "checked" : status} onValueChange={(v) => { setStatus(v); setPage(1) }} disabled={showOnlyChecked}>
              <SelectTrigger
                className="h-10 w-[160px] shrink-0 bg-white text-sm focus:border-input focus:ring-0 focus:ring-offset-0"
                data-testid="product-invoices-status-filter"
                aria-label={t("productInvoicing.list.status")}
              >
                <SelectValue placeholder={t("chargeManagement.billingStatus", { defaultValue: "Billing status" })} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("chargeManagement.anyStatus", { defaultValue: "Any" })}</SelectItem>
                {STATUS_OPTIONS.map((o) => (
                  <SelectItem key={o.value} value={o.value}>{t(o.key, { defaultValue: o.fallback })}</SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={arch} onValueChange={(v) => { setArch(v); setPage(1) }}>
              <SelectTrigger className="h-10 w-[140px] shrink-0 bg-white text-sm focus:border-input focus:ring-0 focus:ring-offset-0" data-testid="product-invoices-arch-filter" aria-label={t("productInvoicing.list.arch")}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("productInvoicing.list.allArches")}</SelectItem>
                <SelectItem value="Upper">{archLabel("Upper")}</SelectItem>
                <SelectItem value="Lower">{archLabel("Lower")}</SelectItem>
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant={showAdvancedFilters ? "secondary" : "outline"}
              className="ml-auto h-10 shrink-0 gap-2 border-gray-300 text-sm"
              title="Open advanced search and filter options. Narrow by date, office, product, and more."
              onClick={() => setShowAdvancedFilters((v) => !v)}
              data-testid="product-invoices-advanced-toggle"
            >
              <Filter className="h-4 w-4" />
              {t("chargeManagement.advanceFilter", { defaultValue: "Advance Filter" })}
            </Button>
          </div>
        </div>

        <ChargeManagementAdvancedFiltersPanel
          open={showAdvancedFilters}
          customerId={scope.lab_id ?? scope.office_id}
          onHide={() => setShowAdvancedFilters(false)}
          onClearAll={clearAllFilters}
          applying={isFetching}
          chips={filterChips}
          advCategoryId={advCategoryId}
          onAdvCategoryIdChange={(id) => { setAdvCategoryId(id); setPage(1) }}
          advSubcategoryId={advSubcategoryId}
          onAdvSubcategoryIdChange={(id) => { setAdvSubcategoryId(id); setPage(1) }}
          advProductId={advProductId}
          onAdvProductIdChange={(id) => { setAdvProductId(id); setPage(1) }}
          advStageId={advStageId}
          onAdvStageIdChange={(id) => { setAdvStageId(id); setPage(1) }}
          advAttachment={advAttachment}
          onAdvAttachmentChange={(v) => { setAdvAttachment(v); setPage(1) }}
          showCasesWithAddon={showCasesWithAddon}
          onShowCasesWithAddonChange={(v) => { setShowCasesWithAddon(v); setPage(1) }}
          showOnlyChecked={showOnlyChecked}
          onShowOnlyCheckedChange={(v) => { setShowOnlyChecked(v); setPage(1) }}
          t={t}
        />

        {isLab && selectedInvoices.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-gray-100 bg-gray-50/50 px-4 pb-4 pt-2">
            <Button
              className="h-10 gap-2 text-sm"
              type="button"
              onClick={() => void handleGenerateStatement()}
              disabled={generateState.isLoading}
              data-testid="product-invoices-generate-statement"
            >
              {generateState.isLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
              {t("productInvoicing.list.generateStatement", { count: selectedInvoices.length })}
            </Button>
            <Button
              variant="outline"
              className="h-10 gap-2 text-sm"
              type="button"
              disabled={bulkBusy}
              onClick={() => void handleBulkChecked()}
              title={
                selectedAllChecked
                  ? "Move selected lines back to “Pending” status."
                  : "Mark selected lines as “Checked”. The review icon will disappear. No changes to billing."
              }
              data-testid="product-invoices-bulk-checked"
            >
              {bulkBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle className="h-4 w-4" />}
              {selectedAllChecked
                ? t("chargeManagement.uncheck", { defaultValue: "Uncheck" })
                : t("chargeManagement.markChecked", { defaultValue: "Mark Checked" })}
            </Button>
          </div>
        )}
      </div>

      {lastStatementId != null && (
        <p className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-[#119933]" data-testid="product-invoices-statement-link">
          {t("productInvoicing.list.statementReady")}{" "}
          <Link href={`/statement-preview/${lastStatementId}`} className="font-medium underline underline-offset-2">
            {t("productInvoicing.list.openStatement")}
          </Link>
        </p>
      )}

      {isError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-6 text-center text-sm text-[#CF0202]" data-testid="product-invoices-error">
          <p className="text-sm">{t("productInvoicing.list.loadFailed")}</p>
          <Button variant="outline" size="sm" className="mt-3" onClick={() => void refetch()}>
            {t("productInvoicing.common.retry")}
          </Button>
        </div>
      ) : (
        <>
          {/* Desktop / tablet: same table as the slip listing */}
          <div className="hidden overflow-x-auto rounded-lg border border-gray-200 bg-white shadow-sm md:block">
            <Table className="text-xs">
              <TableHeader>
                <TableRow className="border-b border-gray-200 bg-gray-50/80 hover:bg-gray-50/80">
                  <TableHead className="w-8 px-1.5 py-2">
                    {isLab && (
                      <Checkbox
                        checked={allSelected}
                        onCheckedChange={(c) => toggleAll(c === true)}
                        disabled={selectable.length === 0}
                        aria-label={t("productInvoicing.table.selectAll")}
                        data-testid="product-invoices-select-all"
                      />
                    )}
                  </TableHead>
                  <ChargeSortableHeader label={t("productInvoicing.table.officeCode")} sortKey="office_code" activeKey={sortBy} direction={sortDirection} onSort={handleSort} />
                  <ChargeSortableHeader label={t("productInvoicing.table.patient")} sortKey="patient_name" activeKey={sortBy} direction={sortDirection} onSort={handleSort} />
                  <TableHead className={TH}>{t("productInvoicing.table.ul")}</TableHead>
                  <ChargeSortableHeader label={t("productInvoicing.table.product")} sortKey="product_name" activeKey={sortBy} direction={sortDirection} onSort={handleSort} />
                  <ChargeSortableHeader label={t("productInvoicing.table.grade")} sortKey="grade_name" activeKey={sortBy} direction={sortDirection} onSort={handleSort} />
                  <TableHead className={TH}>{t("productInvoicing.table.stage")}</TableHead>
                  <TableHead className={TH}>{t("productInvoicing.table.baseTotal")}</TableHead>
                  <TableHead className={TH}>{t("productInvoicing.table.addOn")}</TableHead>
                  <TableHead className={TH}>{t("productInvoicing.table.subTotal")}</TableHead>
                  <TableHead className={TH}>{t("productInvoicing.table.rush")}</TableHead>
                  <TableHead className={TH}>
                    {t("productInvoicing.table.gross")}
                    {selectedInvoices.length > 0 && (
                      <div className="mt-0.5 text-[11px] font-bold text-black tabular-nums" data-testid="product-invoices-selected-gross">
                        {formatChargeMoney(selectedGross)}
                      </div>
                    )}
                  </TableHead>
                  <ChargeSortableHeader label={t("productInvoicing.table.dueDate")} sortKey="due_date" activeKey={sortBy} direction={sortDirection} onSort={handleSort} />
                  <TableHead className={TH}>{t("productInvoicing.table.status")}</TableHead>
                  <TableHead className={TH}>{t("productInvoicing.table.actionsHeader")}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isFetching && rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={15} className="px-1.5 py-8 text-center text-xs text-gray-500" data-testid="product-invoices-loading">
                      {t("productInvoicing.common.loading")}
                    </TableCell>
                  </TableRow>
                )}
                {!isFetching && rows.length === 0 && (
                  <TableRow>
                    <TableCell colSpan={15} className="px-1.5 py-8 text-center text-xs text-gray-500" data-testid="product-invoices-empty">
                      {t("productInvoicing.list.empty")}
                    </TableCell>
                  </TableRow>
                )}
                {rows.map((row, index) => {
                  const inv = invoicesById.get(row.invoiceId)
                  return (
                    <TableRow
                      key={row.id}
                      className={`border-b border-gray-100 ${chargeRowClass(row.status, index)}`}
                      data-testid={`product-invoices-row-${row.invoiceId}`}
                    >
                      <TableCell className="px-1.5 py-1.5">
                        {isLab && (
                          <Checkbox
                            checked={!!selected[row.invoiceId]}
                            disabled={row.onStatement}
                            onCheckedChange={(c) => toggleInvoice(inv, c === true)}
                            aria-label={t("productInvoicing.list.select", { number: row.invoiceNumber })}
                            data-testid={`product-invoices-row-${row.invoiceId}-select`}
                          />
                        )}
                      </TableCell>
                      <TableCell className={`${TD} font-medium whitespace-nowrap`} title={row.officeName}>{row.officeCode}</TableCell>
                      <TableCell className={`${TD} whitespace-nowrap`}>{row.patient}</TableCell>
                      <TableCell className={`${TD} text-center whitespace-nowrap`}>{row.ul}</TableCell>
                      <TableCell className={`${TD} leading-snug max-w-[9rem]`}>
                        {row.product}
                        {row.variation !== "—" && <div className="text-[10px] leading-snug text-gray-500">{row.variation}</div>}
                        <div className="text-[10px] leading-snug text-gray-500">{row.invoiceNumber}</div>
                      </TableCell>
                      <TableCell className={`${TD} whitespace-nowrap`}>{row.grade}</TableCell>
                      <TableCell className={`${TD} whitespace-nowrap`}>{t("productInvoicing.table.allStages")}</TableCell>
                      <TableCell className={`${TD} tabular-nums whitespace-nowrap`}>{row.baseTotal}</TableCell>
                      <TableCell className={`${TD} leading-snug whitespace-pre-line max-w-[7rem]`} data-testid={`product-invoices-row-${row.invoiceId}-addons`}>
                        {row.addOn}
                      </TableCell>
                      <TableCell className={`${TD} tabular-nums whitespace-pre-line`}>{row.subTotal}</TableCell>
                      <TableCell className={`${TD} text-center whitespace-nowrap`}>{row.rPercent}</TableCell>
                      <TableCell className={`${TD} font-medium tabular-nums whitespace-nowrap`} data-testid={`product-invoices-row-${row.invoiceId}-gross`}>
                        {row.gross}
                      </TableCell>
                      <TableCell className={`${TD} whitespace-nowrap`}>{row.dueDate}</TableCell>
                      <TableCell className="px-1.5 py-1.5">
                        <div className="flex flex-col items-start gap-0.5">
                          <Badge className={`text-[10px] px-1.5 py-0 ${chargeStatusBadgeClass(row.status)}`} data-testid="product-invoice-status">
                            {t(`productInvoicing.status.${row.rawStatus.toLowerCase()}`, { defaultValue: row.status })}
                          </Badge>
                          {row.onStatement && <span className="text-[10px] text-gray-500">{t("productInvoicing.list.onStatement")}</span>}
                        </div>
                      </TableCell>
                      <TableCell className="px-1 py-1.5">{renderActions(row)}</TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          </div>

          {/* Phone cards */}
          <div className="space-y-2 md:hidden">
            {isFetching && rows.length === 0 && (
              <p className="py-8 text-center text-sm text-gray-500">{t("productInvoicing.common.loading")}</p>
            )}
            {!isFetching && rows.length === 0 && (
              <p className="rounded-lg border border-dashed px-4 py-10 text-center text-sm text-gray-500">{t("productInvoicing.list.empty")}</p>
            )}
            {rows.map((row) => (
              <div key={row.id} className="rounded-lg border-[1.5px] border-gray-200 p-3" data-testid={`product-invoices-card-${row.invoiceId}`}>
                <div className="flex items-start gap-3">
                  {isLab && (
                    <Checkbox
                      className="mt-1"
                      checked={!!selected[row.invoiceId]}
                      disabled={row.onStatement}
                      onCheckedChange={(c) => toggleInvoice(invoicesById.get(row.invoiceId), c === true)}
                      aria-label={t("productInvoicing.list.select", { number: row.invoiceNumber })}
                    />
                  )}
                  <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setOpenId(row.invoiceId)}>
                    <div className="flex items-start justify-between gap-2">
                      <span className="truncate text-sm font-medium text-gray-900">
                        {row.product !== "—" ? row.product : row.invoiceNumber}
                      </span>
                      <span className="shrink-0 text-base font-semibold tabular-nums">{row.gross}</span>
                    </div>
                    <p className="mt-0.5 truncate text-sm text-gray-700">
                      {[row.patient, row.ul, row.grade !== "—" ? row.grade : null].filter(Boolean).join(" · ")}
                    </p>
                    {row.addOn !== "—" && (
                      <p className="mt-0.5 whitespace-pre-line text-xs text-gray-600">
                        {row.addOn.split("\n").map((a, i) => `${a}  ${row.subTotal.split("\n")[i] ?? ""}`).join("\n")}
                      </p>
                    )}
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                      <Badge className={`text-[10px] px-1.5 py-0 ${chargeStatusBadgeClass(row.status)}`}>
                        {t(`productInvoicing.status.${row.rawStatus.toLowerCase()}`, { defaultValue: row.status })}
                      </Badge>
                      {row.rPercent !== "—" && <span className="text-xs">{t("productInvoicing.table.rush")} {row.rPercent}</span>}
                      <span className="text-xs">{row.dueDate}</span>
                      <span className="truncate text-xs">{row.officeCode !== "—" ? row.officeCode : row.officeName}</span>
                      {row.onStatement && <span className="text-xs">{t("productInvoicing.list.onStatement")}</span>}
                    </div>
                  </button>
                </div>
                <div className="mt-2 flex justify-end border-t pt-1">{renderActions(row)}</div>
              </div>
            ))}
          </div>

          {pagination && pagination.total > 0 && (
            <div className="mt-4 flex flex-col gap-3 text-sm text-gray-600 sm:flex-row sm:items-center sm:justify-between" data-testid="product-invoices-pagination">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Showing {pagination.from ?? 0}–{pagination.to ?? 0} of {pagination.total}
                </span>
                <div className="flex items-center gap-2">
                  <span>Show</span>
                  <Select
                    value={String(perPage)}
                    onValueChange={(value) => {
                      const next = Number(value) as ChargeManagementPerPage
                      if (!CHARGE_MANAGEMENT_PER_PAGE_OPTIONS.includes(next)) return
                      setPerPage(next)
                      setPage(1)
                    }}
                  >
                    <SelectTrigger className="h-8 w-[88px]" data-testid="product-invoices-per-page">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {CHARGE_MANAGEMENT_PER_PAGE_OPTIONS.map((n) => (
                        <SelectItem key={n} value={String(n)}>{n}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <span>entries</span>
                </div>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" type="button" onClick={() => setPage((p) => Math.max(1, p - 1))}
                  disabled={pagination.current_page <= 1 || isFetching}>
                  Previous
                </Button>
                <span className="px-2 py-1">
                  Page {pagination.current_page} of {pagination.last_page}
                </span>
                <Button variant="outline" size="sm" type="button" onClick={() => setPage((p) => p + 1)}
                  disabled={pagination.current_page >= pagination.last_page || isFetching}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </>
      )}

      <ProductInvoiceDetailDialog invoiceId={openId} canManage={isLab} onClose={() => setOpenId(null)} />
    </div>
  )
}
