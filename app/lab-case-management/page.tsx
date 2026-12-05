"use client"

import { useState, useMemo, useEffect, useRef, useCallback } from "react"
import { createPortal } from "react-dom"
import { useSearchParams } from "next/navigation"
import { format } from "date-fns"
import type { DateRange } from "react-day-picker"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { SlipListingCalendarIcon } from "@/components/slip-listing/SlipListingCalendarIcon"
import { X } from "lucide-react"
import { useQuery } from "@tanstack/react-query"
import { fetchLabStageNames } from "./lab-stage-options"
import { useSlipContext } from "./SlipContext"
import { useSlipCreation } from "@/contexts/slip-creation-context"
import SlipAttachmentBrowserDialog from "@/components/slip-attachment-browser-dialog"
import ChangeDateModal from "@/components/change-date-modal"
import DriverHistoryModal from "@/components/driver-history-modal"
import { SlipDriverHistoryViewModal } from "@/components/slip-driver-history-view-modal"
import ReadyToSendModal from "@/components/ready-to-send-modal"
import { useSignatureRequirementSettings } from "@/hooks/use-signature-requirement-settings"
import AddOnsModal from "@/components/add-ons-modal"
import { buildVirtualSlipAddonInputs, type VirtualSlipAddonInputs } from "@/lib/virtual-slip-addon-inputs"
import { virtualSlipRushSlotsShareProduct } from "@/lib/virtual-slip-rush-slots"
import { parseSlipListingDueDate } from "@/lib/slip-listing-due-date"
import { getBusinessSettings, type CaseSchedule, type BusinessHour } from "@/lib/api-business-settings"
import { useBusinessSettingsQuery } from "@/hooks/use-business-settings"
import { useHolidays } from "@/contexts/holidays-context"
import { resolveLabIdFromSlipDetails } from "@/lib/add-stage/preload-state"
import { resolveLibraryCustomerId } from "@/components/case-design-center/utils/libraryCustomerId"
import CallLogModal from "@/components/call-log-modal"
import PrintPreviewModal from "@/components/print-preview-modal"
import DriverLabelSheetModal from "@/components/driver-labels/DriverLabelSheetModal"
import type { DriverLabelSlip } from "@/lib/driver-labels/generate-driver-label-pdf"
import CaseActionModal from "@/components/CaseActionModal"
import RushRequestModal from "@/components/rush-request-modal"
import SendCaseBackToOfficeModal from "@/components/send-case-back-to-office-modal"
import { UndoLocationConfirmModal } from "@/components/undo-location-confirm-modal"
import { postSlipUndoLocation } from "@/lib/api/slip-undo-location"
import {
  buildSlipUndoLocationPreview,
  slipCanSendBackToOffice,
  slipCanHold,
  SLIP_HOLD_REQUIRES_IN_LAB_MESSAGE,
} from "@/lib/slip-location"
import {
  canUndoSlipLocation,
  canToggleSlipPan,
  getStoredSlipUserRole,
} from "@/lib/slip-user-role"
import { formatPanAssigneeName } from "@/lib/slip-pan-color"
import { useAuth } from "@/contexts/auth-context"
import { useRouter } from "next/navigation"
import { useToast } from "@/components/ui/use-toast"
import { usePermissionCapabilities } from "@/hooks/use-permission-capabilities"
import { useGenerateVirtualStatementMutation } from "@/lib/redux/api/billingApi"
import { resolveCaseStatementBillingId } from "@/lib/case-statement-print"
import {
  SLIP_LISTING_DEFAULT_PER_PAGE,
  parseLocationFilterFromUrl,
} from "@/app/lab-case-management/lab-slip-listing-constants"
import {
  SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS,
} from "@/lib/slip-listing-filter-select"
import { VirtualSlipPauseIcon } from "@/components/virtual-slip/VirtualSlipPauseIcon"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { useConnectedOffices } from "@/hooks/use-connected-offices"
import { resolveListingCustomerId } from "@/lib/customer-scope"
import { buildVirtualSlipV2Path } from "@/lib/virtual-slip-routes"
import {
  loadSlipListingLocationFilters,
  loadSlipListingStatusFilters,
  saveSlipListingLocationFilters,
  saveSlipListingStatusFilters,
} from "@/lib/slip-listing-preferences"
import { loadSlipListingPage, saveSlipListingPage } from "@/lib/slip-listing-page"
import { useSlipListingSelection } from "@/hooks/use-slip-listing-selection"
import { printPaperSlipV6ForSlip } from "@/lib/print-paper-slip-v6-from-slip"
// Multiple paper slip print disabled from listing
// import { printPaperSlipV6ForSlips } from "@/lib/print-paper-slip-v6-from-slip"
import {
  resolveListingPaperSlipId,
  // resolveListingPaperSlipJobs,
} from "@/lib/paper-slip-listing-print-ids"
import { useDebounce } from "@/lib/performance-utils"
import { V3CaseWidget } from "./components/V3CaseWidget"
import type { SortDirection } from "./components/V3CaseTable"
import type { ColumnKey } from "./components/V3FilterBar"
import type { V2CaseRowData } from "@/app/lab-case-management/v2/case-table-types"
import { useCancellationBillingPrompt } from "@/components/billing/cancellation-billing-dialog"
import {
  FinalizeArchInvoiceDialog,
  type FinalizeArchTarget,
} from "@/components/billing/product-invoices/finalize-arch-invoice-dialog"

function formatYmd(d: Date): string {
  // Use local calendar date — toISOString() shifts the day back in timezones ahead of UTC.
  return format(d, "yyyy-MM-dd")
}

function formatDueDateRangeLabel(range: { start?: Date; end?: Date }): string {
  if (!range.start) return "Due date range"
  if (!range.end) return format(range.start, "MMM d, yyyy")
  return `${format(range.start, "MMM d, yyyy")} – ${format(range.end, "MMM d, yyyy")}`
}

function getLabCustomerId(): number | null {
  return resolveListingCustomerId()
}

function canSendBackToOffice(row: { locationId?: number; location: string }): boolean {
  return slipCanSendBackToOffice(row)
}

function canPrintStatement(row: { billingId?: number | null }): boolean {
  return typeof row.billingId === "number" && Number.isFinite(row.billingId)
}

function getSortValue(row: V2CaseRowData, key: ColumnKey): string | number {
  switch (key) {
    case "patient":
      return (row.patient || "").toLowerCase()
    case "slip":
      return (row.slipNumber || "").toLowerCase()
    case "panProduct":
      return (row.product || row.pan || "").toLowerCase()
    case "location":
      return (row.location || "").toLowerCase()
    case "status":
      return (row.status || "").toLowerCase()
    case "office":
      return (row.officeCode || "").toLowerCase()
    case "caseNo":
      return (row.caseNumber || "").toLowerCase()
    case "timestamp":
      return new Date(row.createdAt).getTime() || 0
    case "attachments":
      return (row.digitalImpressions?.[0]?.code || row.digitalImpressions?.[0]?.name || "").toLowerCase()
    case "dueDate": {
      if (!row.dueDate) return Number.POSITIVE_INFINITY
      const due = parseSlipListingDueDate(row.dueDate)
      return due ? due.getTime() : Number.POSITIVE_INFINITY
    }
    default:
      return ""
  }
}

const LOCATION_SEQUENCE_ORDER: Record<number, number> = { 1: 0, 2: 1, 3: 2, 4: 3, 5: 4, 6: 5 }

function locationSequenceValue(row: V2CaseRowData): number {
  const id = row.locationId
  return id != null && id in LOCATION_SEQUENCE_ORDER ? LOCATION_SEQUENCE_ORDER[id] : Number.POSITIVE_INFINITY
}

function sortRows(rows: V2CaseRowData[], key: ColumnKey | null, direction: SortDirection, groupByLocationSequence: boolean): V2CaseRowData[] {
  if (groupByLocationSequence) {
    const sorted = [...rows].sort((a, b) => {
      const locDiff = locationSequenceValue(a) - locationSequenceValue(b)
      if (locDiff !== 0) return locDiff
      if (!key) return 0
      const aValue = getSortValue(a, key)
      const bValue = getSortValue(b, key)
      if (aValue < bValue) return direction === "asc" ? -1 : 1
      if (aValue > bValue) return direction === "asc" ? 1 : -1
      return 0
    })
    return sorted
  }
  if (!key) return rows
  const sorted = [...rows].sort((a, b) => {
    const aValue = getSortValue(a, key)
    const bValue = getSortValue(b, key)
    if (aValue < bValue) return -1
    if (aValue > bValue) return 1
    return 0
  })
  return direction === "asc" ? sorted : sorted.reverse()
}

function normalizeStatusFilterValue(status: string): string {
  const value = status.trim().toLowerCase()
  if (value === "on hold" || value === "on-hold") return "on hold"
  if (value === "cancelled" || value === "canceled") return "cancelled"
  if (value === "deleted") return "deleted"
  return value
}

export default function LabSlipV3Page() {
  const { toast } = useToast()
  const { user } = useAuth()
  const { data: listingBusinessSettings } = useBusinessSettingsQuery(resolveListingCustomerId())
  // Lab holidays (already loaded by HolidaysProvider) for the due-date working-day counts.
  const { holidays: labHolidays } = useHolidays()
  const listingCustomerId = resolveListingCustomerId()
  const listingHolidayDates = useMemo(
    () => labHolidays.filter((holiday) => Number(holiday.customer_id) === listingCustomerId).map((holiday) => holiday.date),
    [labHolidays, listingCustomerId],
  )
  const searchParams = useSearchParams()
  const initialLocation = parseLocationFilterFromUrl(searchParams.get("location"))
  const urlLocationParam = searchParams.get("location")

  const [search, setSearch] = useState("")
  const [selectedLocations, setSelectedLocations] = useState<string[]>(() => {
    if (urlLocationParam) {
      return initialLocation === "All" ? [] : [initialLocation]
    }
    return loadSlipListingLocationFilters("lab") ?? (initialLocation === "All" ? ["3"] : [initialLocation])
  })
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(
    () => loadSlipListingStatusFilters("lab") ?? ["In Progress"],
  )
  const [currentPage, setCurrentPage] = useState(1)
  const [listingPageReady, setListingPageReady] = useState(false)
  const [itemsPerPage, setItemsPerPage] = useState(SLIP_LISTING_DEFAULT_PER_PAGE)
  const [selected, setSelected] = useSlipListingSelection("lab")
  const [menuRow, setMenuRow] = useState<number | null>(null)
  const [archiveConfirm, setArchiveConfirm] = useState<number | null>(null)
  const [printDropdownOpen, setPrintDropdownOpen] = useState<number | null>(null)
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false)
  const [dateRange, setDateRange] = useState<{ start?: Date; end?: Date }>({})
  const [dateRangeOpen, setDateRangeOpen] = useState(false)
  const [officeFilter, setOfficeFilter] = useState("All")
  const [productType, setProductType] = useState("All")
  const [doctorFilter, setDoctorFilter] = useState("All")
  const [stageFilter, setStageFilter] = useState("All")
  const [showWithAttachments, setShowWithAttachments] = useState(false)
  const [sortKey, setSortKey] = useState<ColumnKey | null>("dueDate")
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc")

  const [showAttachModal, setShowAttachModal] = useState(false)
  const [selectedCaseForAttachment, setSelectedCaseForAttachment] = useState<{
    caseId: number; slipId: number; caseNumber: string; patient: string; doctor: string
  } | null>(null)
  const [showChangeDateModal, setShowChangeDateModal] = useState(false)
  const [selectedSlipForDateChange, setSelectedSlipForDateChange] = useState<V2CaseRowData | null>(null)
  const [showDriverHistoryModal, setShowDriverHistoryModal] = useState(false)
  const [slipForDriverHistoryView, setSlipForDriverHistoryView] = useState<V2CaseRowData | null>(null)
  const [selectedSlipForDriverHistory, setSelectedSlipForDriverHistory] = useState<V2CaseRowData | null>(null)
  const [showAddOnsModal, setShowAddOnsModal] = useState(false)
  const [selectedSlipForAddOns, setSelectedSlipForAddOns] = useState<V2CaseRowData | null>(null)
  const [addonInputs, setAddonInputs] = useState<VirtualSlipAddonInputs | null>(null)
  const [showCallLogModal, setShowCallLogModal] = useState(false)
  const [selectedSlipForCallLog, setSelectedSlipForCallLog] = useState<V2CaseRowData | null>(null)
  const [showPrintPreview, setShowPrintPreview] = useState(false)
  const [selectedSlipForPrint, setSelectedSlipForPrint] = useState<V2CaseRowData | null>(null)
  const [showDriverLabelModal, setShowDriverLabelModal] = useState(false)
  const [driverLabelSlips, setDriverLabelSlips] = useState<DriverLabelSlip[]>([])
  const [driverLabelLoading, setDriverLabelLoading] = useState(false)
  const [showReadyToSendModal, setShowReadyToSendModal] = useState(false)
  const [readyToSendSlip, setReadyToSendSlip] = useState<V2CaseRowData | null>(null)
  const [readyToSendSubmitting, setReadyToSendSubmitting] = useState(false)
  const [showRushModal, setShowRushModal] = useState(false)
  const [selectedSlipForRush, setSelectedSlipForRush] = useState<V2CaseRowData | null>(null)
  const [rushCaseSchedule, setRushCaseSchedule] = useState<CaseSchedule | null>(null)
  const [labBusinessHours, setLabBusinessHours] = useState<BusinessHour[] | null>(null)
  const [showSendBackToOfficeModal, setShowSendBackToOfficeModal] = useState(false)
  const [selectedSlipForSendBackToOffice, setSelectedSlipForSendBackToOffice] = useState<V2CaseRowData | null>(null)
  const [sendBackToOfficeSubmitting, setSendBackToOfficeSubmitting] = useState(false)
  const [cancelSlipModalOpen, setCancelSlipModalOpen] = useState(false)
  const [selectedSlipForCancel, setSelectedSlipForCancel] = useState<V2CaseRowData | null>(null)
  const [cancelSlipSubmitting, setCancelSlipSubmitting] = useState(false)
  const [deleteSlipModalOpen, setDeleteSlipModalOpen] = useState(false)
  const [selectedSlipForDelete, setSelectedSlipForDelete] = useState<V2CaseRowData | null>(null)
  const [deleteSlipSubmitting, setDeleteSlipSubmitting] = useState(false)
  const [restoreSlipModalOpen, setRestoreSlipModalOpen] = useState(false)
  const [selectedSlipForRestore, setSelectedSlipForRestore] = useState<V2CaseRowData | null>(null)
  const [restoreSlipSubmitting, setRestoreSlipSubmitting] = useState(false)
  const [holdSlipModalOpen, setHoldSlipModalOpen] = useState(false)
  const [selectedSlipForHold, setSelectedSlipForHold] = useState<V2CaseRowData | null>(null)
  const [holdSlipSubmitting, setHoldSlipSubmitting] = useState(false)
  const [undoLocationModalOpen, setUndoLocationModalOpen] = useState(false)
  const [selectedSlipForUndoLocation, setSelectedSlipForUndoLocation] = useState<V2CaseRowData | null>(null)
  const [undoLocationSubmitting, setUndoLocationSubmitting] = useState(false)

  const allowUndoLocation = canUndoSlipLocation(getStoredSlipUserRole())
  const canOverridePanColor = Boolean(user?.can_override_pan_color)
  const allowPanToggle =
    canToggleSlipPan(getStoredSlipUserRole()) &&
    typeof user?.pan_color === "string" &&
    /^#[0-9A-Fa-f]{6}$/.test(user.pan_color)

  const {
    readyToSendRequired,
    readyToSendPhotoEnabled,
    readyToSendPhotoRequired,
  } = useSignatureRequirementSettings(showReadyToSendModal)

  const { officesAsLabs: connectedOffices } = useConnectedOffices({ enabled: showAdvancedFilter, includeOnHold: true })

  const {
    slips, loading, fetchLabSlips, fetchDriverPrintData,
    createCustomDeliveryDate, fetchOfficeSlips, fetchCustomDeliveryDates,
    readyToSend, labListingPagination, updateSlipAttachmentState, rushCasePanColor,
    toggleSlipPan,
  } = useSlipContext()
  const { fetchProductAddons, requestSlipRush, cancelSlipRush, cancelSlip, softDeleteSlip, restoreSlip, holdSlip, sendBackToOfficeSlip } = useSlipCreation()
  const { canCancelCase, canDeleteCase, canViewBilling } = usePermissionCapabilities()
  const [generateVirtualStatement] = useGenerateVirtualStatementMutation()
  const { promptForSlip: promptCancellationBilling, dialog: cancellationBillingDialog } = useCancellationBillingPrompt()
  const [finalizeArchTarget, setFinalizeArchTarget] = useState<FinalizeArchTarget | null>(null)
  const router = useRouter()

  const dateRangeKey = useMemo(
    () => `${dateRange.start?.toISOString() ?? ""}|${dateRange.end?.toISOString() ?? ""}`,
    [dateRange.start, dateRange.end]
  )
  const debouncedSearch = useDebounce(search, 400)
  const filterSig = useMemo(
    () => [
      debouncedSearch,
      selectedLocations.join(","),
      selectedStatuses.join(","),
      officeFilter,
      productType,
      stageFilter,
      dateRangeKey,
      showWithAttachments ? "attachments" : "",
    ].join("|"),
    [debouncedSearch, selectedLocations, selectedStatuses, officeFilter, productType, stageFilter, dateRangeKey, showWithAttachments]
  )
  const prevFilterSigRef = useRef<string | null>(null)

  useEffect(() => {
    saveSlipListingLocationFilters("lab", selectedLocations)
  }, [selectedLocations])

  useEffect(() => {
    saveSlipListingStatusFilters("lab", selectedStatuses)
  }, [selectedStatuses])

  useEffect(() => {
    setCurrentPage(loadSlipListingPage("lab"))
    setListingPageReady(true)
  }, [])

  useEffect(() => {
    if (!listingPageReady) return
    saveSlipListingPage("lab", currentPage)
  }, [listingPageReady, currentPage])

  useEffect(() => {
    if (!listingPageReady) return
    const customerId = getLabCustomerId()
    if (!customerId) return

    const filtersJustChanged = prevFilterSigRef.current !== null && prevFilterSigRef.current !== filterSig
    if (filtersJustChanged) {
      prevFilterSigRef.current = filterSig
      if (currentPage !== 1) setCurrentPage(1)
    } else {
      prevFilterSigRef.current = filterSig
    }

    const pageToFetch = filtersJustChanged ? 1 : currentPage
    const selectedLocationIds = selectedLocations.map(Number).filter((id) => !Number.isNaN(id))
    void fetchLabSlips(customerId, {
      q: debouncedSearch.trim() || undefined,
      location_ids: selectedLocationIds.length > 0 ? selectedLocationIds : undefined,
      office_code: officeFilter !== "All" ? officeFilter : undefined,
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
      has_attachments: showWithAttachments ? true : undefined,
      stage_name: stageFilter !== "All" ? stageFilter : undefined,
      product_name: productType !== "All" ? productType : undefined,
      delivery_date_start: dateRange.start ? formatYmd(dateRange.start) : undefined,
      delivery_date_end: dateRange.end ? formatYmd(dateRange.end) : undefined,
      page: pageToFetch,
      per_page: itemsPerPage,
    })
  }, [listingPageReady, filterSig, currentPage, itemsPerPage, fetchLabSlips, selectedLocations, selectedStatuses, officeFilter, showWithAttachments, productType, stageFilter, dateRange.start, dateRange.end])

  // Advanced-filter dropdown options accumulate across fetches instead of being
  // derived solely from the latest (already-filtered) `slips` response — otherwise
  // narrowing one filter (e.g. product type) shrinks `slips` and makes every other
  // dropdown's option list (and possibly its selected value) disappear.
  const seenOfficesRef = useRef<Set<string>>(new Set())
  const seenDoctorsRef = useRef<Set<string>>(new Set())
  const seenProductNamesRef = useRef<Set<string>>(new Set())
  const { data: allStages = [], isLoading: stagesLoading, isError: stagesFailed } = useQuery({
    queryKey: ["lab-listing-stage-options", listingCustomerId],
    enabled: showAdvancedFilter && Boolean(listingCustomerId),
    queryFn: () => fetchLabStageNames(listingCustomerId!),
    staleTime: 60_000,
  })

  useMemo(() => {
    slips.forEach((s) => {
      if (s.officeCode) seenOfficesRef.current.add(s.officeCode)
      seenDoctorsRef.current.add(s.doctor || "Unknown")
      ;(s.productNames || []).forEach((name) => {
        const normalized = name.trim()
        if (!normalized) return
        if (/^(upper|lower)$/i.test(normalized)) return
        seenProductNamesRef.current.add(normalized)
      })
    })
  }, [slips])

  const allDoctors = useMemo(() => Array.from(seenDoctorsRef.current), [slips])
  const allProductNames = useMemo(() => Array.from(seenProductNamesRef.current).sort((a, b) => a.localeCompare(b)), [slips])

  const officeFilterOptions = useMemo(() => {
    const seen = new Set<string>()
    const fromConnections = connectedOffices
      .map((office) => {
        const value = (office.code || office.name || "").trim()
        if (!value || seen.has(value)) return null
        seen.add(value)
        const label = office.code && office.name && office.code !== office.name
          ? `${office.name} (${office.code})`
          : office.name || office.code || value
        return { value, label }
      })
      .filter((option): option is { value: string; label: string } => Boolean(option))

    const fromSlips = Array.from(seenOfficesRef.current)
      .filter((code) => code && !seen.has(code))
      .map((code) => ({ value: code, label: code }))

    return [
      { value: "All", label: "All Offices" },
      ...fromConnections,
      ...fromSlips,
    ]
  }, [connectedOffices, slips])

  const doctorFilterOptions = useMemo(
    () => [
      { value: "All", label: "All Doctors" },
      ...allDoctors.filter(Boolean).map((doctor) => ({ value: doctor, label: doctor })),
    ],
    [allDoctors]
  )

  const productFilterOptions = useMemo(
    () => [
      { value: "All", label: "All products" },
      ...allProductNames.map((product) => ({ value: product, label: product })),
    ],
    [allProductNames]
  )

  const slipsPage = useMemo(() => {
    // Status is server-filtered (slip OR product status). Do not re-filter by
    // slip.status alone — mixed-arch hold/progress cases would be dropped.
    const filtered = slips.filter((slip) => {
      if (selectedLocations.length > 0 && !selectedLocations.includes(String(slip.locationId ?? ""))) {
        return false
      }
      if (doctorFilter !== "All" && slip.doctor !== doctorFilter) {
        return false
      }
      return true
    })
    return sortRows(filtered, sortKey, sortDirection, selectedLocations.length === 0)
  }, [selectedLocations, slips, doctorFilter, sortKey, sortDirection])

  const handleSortChange = useCallback((key: ColumnKey) => {
    if (sortKey === key) {
      setSortDirection((currentDirection) => (currentDirection === "asc" ? "desc" : "asc"))
    } else {
      setSortKey(key)
      setSortDirection("asc")
    }
  }, [sortKey])
  const clientFiltering = doctorFilter !== "All"
  const totalListingCount = clientFiltering ? slipsPage.length : labListingPagination?.total ?? slips.length
  const maxPage = clientFiltering ? 1 : Math.max(1, labListingPagination?.last_page ?? 1)

  const handleLocationFilterChange = (value: string) => {
    setSelectedLocations((current) => {
      if (value === "All") return []
      return current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
    })
  }

  const handleStatusFilterChange = (status: string) => {
    const normalized = normalizeStatusFilterValue(status)
    setSelectedStatuses((current) => {
      if (normalized === "deleted") {
        return current.some((item) => normalizeStatusFilterValue(item) === "deleted")
          ? []
          : ["Deleted"]
      }
      const withoutDeleted = current.filter((item) => normalizeStatusFilterValue(item) !== "deleted")
      return withoutDeleted.some((item) => normalizeStatusFilterValue(item) === normalized)
        ? withoutDeleted.filter((item) => normalizeStatusFilterValue(item) !== normalized)
        : [...withoutDeleted, status]
    })
  }

  const handleClearQuickFilters = () => {
    setSelectedLocations([])
    setSelectedStatuses([])
  }

  const handleClearAdvancedFilters = () => {
    setDateRange({})
    setDateRangeOpen(false)
    setProductType("All")
    setDoctorFilter("All")
    setStageFilter("All")
    setOfficeFilter("All")
    setShowWithAttachments(false)
  }

  const selectedDueDateRange = useMemo<DateRange | undefined>(() => {
    if (!dateRange.start && !dateRange.end) return undefined
    return { from: dateRange.start, to: dateRange.end }
  }, [dateRange.start, dateRange.end])

  const handleDueDateRangeSelect = (range: DateRange | undefined) => {
    if (!range?.from) {
      setDateRange({})
      return
    }
    setDateRange({ start: range.from, end: range.to })
    if (range.to) {
      setDateRangeOpen(false)
    }
  }

  const allOnPageSelected = slipsPage.length > 0 && slipsPage.every((s) => selected.includes(s.id))
  const someOnPageSelected = slipsPage.some((s) => selected.includes(s.id))
  const selectAllHeaderChecked: boolean | "indeterminate" = allOnPageSelected ? true : someOnPageSelected ? "indeterminate" : false

  const handleSelectAllPage = () => {
    if (allOnPageSelected) {
      setSelected(selected.filter((id) => !slipsPage.map((s) => s.id).includes(id)))
    } else {
      setSelected([...selected, ...slipsPage.filter((s) => !selected.includes(s.id)).map((s) => s.id)])
    }
  }

  const refreshCurrentListing = useCallback(() => {
    const customerId = getLabCustomerId()
    if (!customerId) return
    void fetchLabSlips(customerId)
  }, [fetchLabSlips])

  const refreshSlipsAfterCustomDeliveryDate = () => {
    try {
      if (typeof window !== "undefined") {
        const customerId = resolveListingCustomerId()
        const customerType = localStorage.getItem("customerType")
        if (customerId) {
          if (customerType === "lab") {
            void fetchLabSlips(customerId)
          } else if (customerType === "office") {
            void fetchOfficeSlips(customerId)
          } else {
            void fetchLabSlips(customerId)
            void fetchOfficeSlips(customerId)
          }
        }
      }
    } catch (err) {
      console.error("Error refreshing slips after creating custom date:", err)
    }
  }

  const loadAddonInputsForSlip = useCallback(async (slipId: number) => {
    setAddonInputs(null)
    setRushCaseSchedule(null)
    setLabBusinessHours(null)
    if (!slipId) return
    try {
      const token = typeof window !== "undefined" ? localStorage.getItem("token") : null
      const url = new URL(`/v1/slip/slip/${slipId}/details`, process.env.NEXT_PUBLIC_API_BASE_URL)
      const res = await fetch(url.toString(), {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      })
      if (res.status === 401) { window.location.href = "/login"; return }
      const json = await res.json()
      const details = json?.data ?? null
      setAddonInputs(buildVirtualSlipAddonInputs(details))
      // Load the lab's rush settings (fee %, turnaround, weekoffs/holidays) from the
      // same slip details payload, exactly as the virtual slip does.
      const customerId = resolveLibraryCustomerId(resolveLabIdFromSlipDetails(details))
      if (customerId) {
        getBusinessSettings(customerId)
          .then((settings) => {
            setRushCaseSchedule(settings?.case_schedule ?? null)
            setLabBusinessHours(settings?.business_hours ?? null)
          })
          .catch(() => {
            setRushCaseSchedule(null)
            setLabBusinessHours(null)
          })
      }
    } catch {
      setAddonInputs(null)
    }
  }, [])

  // --- Row action handlers ---
  const handleOpenReadyToSend = (slip: V2CaseRowData) => { setReadyToSendSlip(slip); setShowReadyToSendModal(true) }
  const handleConfirmReadyToSend = async (payload: { signature: string; image?: File | null }) => {
    if (!readyToSendSlip) return
    setReadyToSendSubmitting(true)
    try {
      const res = await readyToSend(readyToSendSlip.id, payload)
      if (res?.success) {
        toast({ title: "Success", description: res.message || "Slip marked as ready to send.", duration: 3000 })
        setShowReadyToSendModal(false); setReadyToSendSlip(null)
      } else {
        toast({ title: "Error", description: res?.message ?? "Could not mark slip as ready to send.", variant: "destructive", duration: 5000 })
      }
    } catch {
      toast({ title: "Error", description: "Could not mark slip as ready to send.", variant: "destructive", duration: 5000 })
    } finally {
      setReadyToSendSubmitting(false)
    }
  }

  const handlePrintPaperSlip = (slip: V2CaseRowData) => {
    const idToSend = resolveListingPaperSlipId(slip)
    if (idToSend === null) {
      toast({ title: "No valid slip", description: "This slip does not have a valid slip ID.", variant: "destructive" })
      return
    }
    return printPaperSlipV6ForSlip(idToSend, slip.caseId ?? undefined).catch((error: unknown) => {
      toast({
        title: "Unable to print paper slip",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
      })
    })
  }

  const handlePrintStatement = (slip: V2CaseRowData) => {
    void (async () => {
      const billingId = resolveCaseStatementBillingId(slip)
      if (billingId == null) {
        toast({ title: "Statement not available", description: "No billing invoice was found for this case yet.", variant: "destructive" })
        return
      }
      try {
        const result = await generateVirtualStatement(billingId).unwrap()
        const html = result?.data?.html
        if (!html) {
          toast({ title: "Statement unavailable", description: "The server did not return a statement for this case.", variant: "destructive" })
          return
        }
        const win = window.open("about:blank", "_blank", "width=1200,height=900")
        if (!win) {
          toast({ title: "Pop-up blocked", description: "Please allow pop-ups for this site and try again.", variant: "destructive" })
          return
        }
        const printHtml = html.includes("</body>")
          ? html.replace("</body>", "<script>window.onload=function(){window.print();window.onafterprint=function(){window.close()}}<\/script></body>")
          : html + "<script>window.onload=function(){window.print();window.onafterprint=function(){window.close()}}<\/script>"
        win.document.open(); win.document.write(printHtml); win.document.close(); win.focus()
      } catch {
        toast({ title: "Failed to load statement", description: "Could not retrieve the statement from the server.", variant: "destructive" })
      }
    })()
  }

  const handleOpenRushCase = (slip: V2CaseRowData) => {
    setSelectedSlipForRush(slip); setShowRushModal(true); void loadAddonInputsForSlip(slip.id)
  }
  const handleRemoveRushCase = async () => {
    if (!selectedSlipForRush?.id) return
    try {
      await cancelSlipRush(selectedSlipForRush.id)
      toast({ title: "Rush removed", description: "The rush request was cancelled.", duration: 3000 })
      setShowRushModal(false); setSelectedSlipForRush(null); refreshCurrentListing()
    } catch (error) {
      toast({ title: "Unable to remove rush", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" })
    }
  }
  const handleConfirmRushCase = async (rushData: {
    targetDate?: string | null
    isOverride?: boolean
    rushFee?: number
    rushPercentage?: number
  }) => {
    if (!selectedSlipForRush?.id) return
    if (!rushData?.targetDate) {
      toast({ title: "Rush date required", description: "Please select a target delivery date first.", variant: "destructive" })
      return
    }
    try {
      await requestSlipRush(selectedSlipForRush.id, {
        requested_delivery_date: rushData.targetDate,
        ...(rushData.isOverride
          ? {
              is_override: true,
              rush_fee: rushData.rushFee,
              rush_percentage: rushData.rushPercentage,
            }
          : {}),
      })
      toast({ title: "Rush case updated", description: "The rush request was submitted successfully.", duration: 3000 })
      setShowRushModal(false); setSelectedSlipForRush(null); refreshCurrentListing()
    } catch (error) {
      toast({ title: "Unable to rush case", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" })
    }
  }

  const handleConfirmSendBackToOffice = async (reason: string) => {
    if (!selectedSlipForSendBackToOffice?.id || !reason.trim()) return
    setSendBackToOfficeSubmitting(true)
    try {
      await sendBackToOfficeSlip(selectedSlipForSendBackToOffice.id, reason.trim())
      toast({ title: "Case sent back to office", description: "The case was returned to the office successfully.", duration: 3000 })
      setShowSendBackToOfficeModal(false); setSelectedSlipForSendBackToOffice(null); refreshCurrentListing()
    } catch (error) {
      toast({ title: "Unable to send case back", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive" })
    } finally {
      setSendBackToOfficeSubmitting(false)
    }
  }

  const handleConfirmCancelCase = async (reason: string) => {
    if (!selectedSlipForCancel?.id || !reason.trim()) return
    setCancelSlipSubmitting(true)
    try {
      const cancelledSlipId = selectedSlipForCancel.id
      const res = await cancelSlip(cancelledSlipId, reason.trim())
      toast({ title: "Case cancelled", description: res?.message ?? "The case was cancelled successfully.", duration: 3000 })
      setCancelSlipModalOpen(false); setSelectedSlipForCancel(null); refreshCurrentListing()
      void promptCancellationBilling(cancelledSlipId)
    } catch (error) {
      toast({ title: "Unable to cancel case", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive", duration: 5000 })
    } finally {
      setCancelSlipSubmitting(false)
    }
  }

  const handleConfirmDeleteSlip = async (reason: string) => {
    if (!selectedSlipForDelete?.id || !reason.trim()) return
    setDeleteSlipSubmitting(true)
    try {
      const res = await softDeleteSlip(selectedSlipForDelete.id, reason.trim())
      toast({ title: "Slip deleted", description: res?.message ?? "The slip was deleted successfully.", duration: 3000 })
      setDeleteSlipModalOpen(false); setSelectedSlipForDelete(null); refreshCurrentListing()
    } catch (error) {
      toast({ title: "Unable to delete slip", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive", duration: 5000 })
    } finally {
      setDeleteSlipSubmitting(false)
    }
  }

  const handleConfirmRestoreSlip = async (reason: string) => {
    if (!selectedSlipForRestore?.id) return
    setRestoreSlipSubmitting(true)
    try {
      const res = await restoreSlip(selectedSlipForRestore.id, reason.trim() || undefined)
      toast({ title: "Slip restored", description: res?.message ?? "The slip was restored to In Progress.", duration: 3000 })
      setRestoreSlipModalOpen(false); setSelectedSlipForRestore(null); refreshCurrentListing()
    } catch (error) {
      toast({ title: "Unable to restore slip", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive", duration: 5000 })
    } finally {
      setRestoreSlipSubmitting(false)
    }
  }

  const handleConfirmUndoLocation = async () => {
    if (!selectedSlipForUndoLocation?.id) return
    setUndoLocationSubmitting(true)
    try {
      const res = await postSlipUndoLocation(selectedSlipForUndoLocation.id)
      toast({
        title: "Sent to previous location",
        description: res.message || "The slip was moved back one location step.",
        duration: 4000,
      })
      setUndoLocationModalOpen(false)
      setSelectedSlipForUndoLocation(null)
      refreshCurrentListing()
    } catch (error) {
      toast({
        title: "Unable to undo location",
        description: error instanceof Error ? error.message : "Please try again.",
        variant: "destructive",
        duration: 5000,
      })
    } finally {
      setUndoLocationSubmitting(false)
    }
  }

  const handleOpenHoldCase = (row: V2CaseRowData) => {
    if (!slipCanHold({ locationId: row.locationId, location: row.location })) {
      toast({ title: "Cannot put on hold", description: SLIP_HOLD_REQUIRES_IN_LAB_MESSAGE, variant: "destructive", duration: 5000 })
      return
    }
    setSelectedSlipForHold(row)
    setHoldSlipModalOpen(true)
  }

  const handleConfirmHoldCase = async (reason: string) => {
    if (!selectedSlipForHold?.id || !reason.trim()) return
    setHoldSlipSubmitting(true)
    try {
      const res = await holdSlip(selectedSlipForHold.id, reason.trim())
      toast({ title: "Case put on hold", description: res?.message ?? "The case has been put on hold successfully.", duration: 3000 })
      setHoldSlipModalOpen(false); setSelectedSlipForHold(null); refreshCurrentListing()
    } catch (error) {
      toast({ title: "Unable to put case on hold", description: error instanceof Error ? error.message : "Please try again.", variant: "destructive", duration: 5000 })
    } finally {
      setHoldSlipSubmitting(false)
    }
  }

  const handleCopyCaseIdentifier = async (row: V2CaseRowData) => {
    const value = row.slipNumber || row.caseNumber || String(row.id)
    try {
      await navigator.clipboard.writeText(value)
      toast({ title: "Copied", description: value + " copied to clipboard.", duration: 2500 })
    } catch {
      toast({ title: "Copy failed", description: "Could not copy the case identifier.", variant: "destructive" })
    }
  }

  const handleTogglePan = async (row: V2CaseRowData) => {
    const assignment = row.panColorAssignment
    const assigneeName = formatPanAssigneeName(assignment?.assignedBy)
    const isOwn =
      Boolean(assignment) &&
      Boolean(user?.id) &&
      assignment!.assignedBy.id === user!.id

    if (assignment && !isOwn && !canOverridePanColor) {
      toast({ title: `Assigned to ${assigneeName}.`, duration: 3000 })
      return
    }

    const previousName = assigneeName
    const result = await toggleSlipPan(row.id)
    if (!result) {
      toast({
        title: "Unable to update pan color",
        description: "Please try again.",
        variant: "destructive",
      })
      return
    }

    if (result.action === "blocked") {
      toast({
        title: `Assigned to ${formatPanAssigneeName(result.pan_color?.assignedBy)}.`,
        duration: 3000,
      })
      return
    }

    if (!result.success) {
      toast({
        title: "Unable to update pan color",
        description: result.message || "Please try again.",
        variant: "destructive",
      })
      return
    }

    if (result.action === "overridden") {
      const nextName = formatPanAssigneeName(result.pan_color?.assignedBy)
      toast({
        title: `Reassigned: ${formatPanAssigneeName(result.previous_assigned_by) || previousName} → ${nextName}`,
        duration: 3000,
      })
    }
  }

  const openDriverLabelModal = async (rowIds: number[]) => {
    if (!rowIds.length) {
      toast({ title: "No slips selected", description: "Please select slips to print.", variant: "destructive" })
      return
    }
    setDriverLabelSlips([])
    setDriverLabelLoading(true)
    setShowDriverLabelModal(true)
    try {
      const data = await fetchDriverPrintData(rowIds)
      if (!data?.slips?.length) {
        toast({ title: "Failed to fetch driver print data.", variant: "destructive" })
        setShowDriverLabelModal(false)
        return
      }
      setDriverLabelSlips(data.slips as unknown as DriverLabelSlip[])
    } catch {
      toast({ title: "Failed to load driver labels.", variant: "destructive" })
      setShowDriverLabelModal(false)
    } finally {
      setDriverLabelLoading(false)
    }
  }

  // Multiple paper slip print disabled from listing
  // const handleBulkPrintPaperSlip = () => {
  //   if (!selected.length) return
  //   const selectedRows = slips.filter((slip) => selected.includes(slip.id))
  //   const jobs = resolveListingPaperSlipJobs(selectedRows)
  //   if (!jobs.length) {
  //     toast({ title: "No valid slips", description: "Please select slips with valid slip IDs.", variant: "destructive" })
  //     return
  //   }
  //   void printPaperSlipV6ForSlips(jobs).catch((error: unknown) => {
  //     toast({
  //       title: "Unable to print paper slip",
  //       description: error instanceof Error ? error.message : "Please try again.",
  //       variant: "destructive",
  //     })
  //   })
  // }


  const advancedFilterContent = showAdvancedFilter ? (
    <div className="border-b border-[#e5e7eb] bg-white px-4 py-3">
      <div className="mb-2 flex items-center justify-between">
        <h3 className="text-sm font-medium text-gray-900">Advanced Filters</h3>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 px-2 text-xs text-blue-600 hover:text-blue-700"
          onClick={handleClearAdvancedFilters}
        >
          Clear all Filters
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <SearchableSelect
          value={officeFilter}
          onValueChange={(value) => setOfficeFilter(value || "All")}
          placeholder="All Offices"
          searchPlaceholder="Search offices..."
          emptyMessage="No offices found."
          className={`h-9 ${SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}`}
          options={officeFilterOptions}
        />

        <SearchableSelect
          value={productType}
          onValueChange={(value) => setProductType(value || "All")}
          placeholder="All products"
          searchPlaceholder="Search products..."
          emptyMessage="No products found."
          className={`h-9 ${SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}`}
          options={productFilterOptions}
        />

        <Select value={stageFilter} onValueChange={setStageFilter}>
          <SelectTrigger className={`h-9 ${SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}`}>
            <SelectValue placeholder="All Stages" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="All">All Stages</SelectItem>
            {stagesLoading && <p role="status" className="px-2 py-1 text-sm">Loading stages…</p>}
            {stagesFailed && <p role="alert" className="px-2 py-1 text-sm">Couldn’t load lab stages.</p>}
            {allStages.map((stage) => (
              <SelectItem key={stage} value={stage}>{stage}</SelectItem>
            ))}
          </SelectContent>
        </Select>

        <SearchableSelect
          value={doctorFilter}
          onValueChange={(value) => setDoctorFilter(value || "All")}
          placeholder="All Doctors"
          searchPlaceholder="Search doctors..."
          emptyMessage="No doctors found."
          className={`h-9 ${SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}`}
          options={doctorFilterOptions}
        />

        <Popover open={dateRangeOpen} onOpenChange={setDateRangeOpen}>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className={`group h-9 justify-start text-left font-normal sm:col-span-2 ${SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}`}
            >
              <SlipListingCalendarIcon className="mr-2 shrink-0" />
              <span className={`truncate ${dateRange.start ? "" : "text-gray-500"}`}>
                {formatDueDateRangeLabel(dateRange)}
              </span>
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-auto p-0" align="start">
            <Calendar
              mode="range"
              numberOfMonths={2}
              defaultMonth={selectedDueDateRange?.from}
              selected={selectedDueDateRange}
              onSelect={handleDueDateRangeSelect}
              disabled={(date) => date < new Date("1900-01-01")}
              initialFocus
            />
          </PopoverContent>
        </Popover>

        <label className="flex h-9 items-center gap-2 text-xs text-gray-700 sm:col-span-2">
          <span className="relative shrink-0">
            <input
              type="checkbox"
              checked={showWithAttachments}
              onChange={(e) => setShowWithAttachments(e.target.checked)}
              className="sr-only"
            />
            <span className={`block h-5 w-9 rounded-full transition-colors ${showWithAttachments ? "bg-blue-600" : "bg-gray-300"}`}>
              <span className={`block h-4 w-4 translate-y-0.5 rounded-full bg-white shadow transition-transform ${showWithAttachments ? "translate-x-4" : "translate-x-0.5"}`} />
            </span>
          </span>
          Show only cases with attachments
        </label>
      </div>
    </div>
  ) : null

  const selectedStatementRow = selected.length === 1 ? slipsPage.find((row) => row.id === selected[0]) : undefined

  return (
    <div>
      <main className="w-full px-4 pb-4">
        <V3CaseWidget
          listingProfile="lab"
          businessHours={listingBusinessSettings?.business_hours}
          holidays={listingHolidayDates}
          search={search}
          onSearchChange={setSearch}
          onSearchEnter={() => {
            if (slipsPage.length === 1) {
              router.push(buildVirtualSlipV2Path(slipsPage[0].caseId, slipsPage[0].id))
            }
          }}
          onAdvancedFilterClick={() => setShowAdvancedFilter((open) => !open)}
          advancedFilterActive={
            !!dateRange.start ||
            !!dateRange.end ||
            officeFilter !== "All" ||
            productType !== "All" ||
            doctorFilter !== "All" ||
            stageFilter !== "All" ||
            showWithAttachments
          }
          advancedFilterContent={advancedFilterContent}
          locations={selectedLocations}
          onLocationChange={handleLocationFilterChange}
          statuses={selectedStatuses}
          onStatusChange={handleStatusFilterChange}
          onClearQuickFilters={handleClearQuickFilters}
          rows={slipsPage}
          loading={loading}
          selected={selected}
          selectAllChecked={selectAllHeaderChecked}
          onSelectAll={handleSelectAllPage}
          onClearSelection={() => setSelected([])}
          onSelectRow={(id) => setSelected((cur) => cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id])}
          rowActions={{
            onOpen: (row) => router.push(buildVirtualSlipV2Path(row.caseId, row.id)),
            onPrintPaperSlip: handlePrintPaperSlip,
            onPrintDriverLabel: (slip) => void openDriverLabelModal([slip.id]),
            onPrintStatement: handlePrintStatement,
            onCallLog: (slip) => { setSelectedSlipForCallLog(slip); setShowCallLogModal(true) },
            onAddOns: (slip) => { setSelectedSlipForAddOns(slip); setShowAddOnsModal(true); void loadAddonInputsForSlip(slip.id) },
            onAttachment: (slip) => {
              setSelectedCaseForAttachment({ caseId: slip.caseId ?? slip.id, slipId: slip.id, caseNumber: slip.caseNumber ?? "", patient: slip.patient ?? "", doctor: slip.doctor ?? "" })
              setShowAttachModal(true)
            },
            onCopy: (row) => void handleCopyCaseIdentifier(row),
            onEdit: (slip) => router.push(buildVirtualSlipV2Path(slip.caseId, slip.id)),
            onHold: handleOpenHoldCase,
            onChangeDueDate: (slip) => { setSelectedSlipForDateChange(slip); setShowChangeDateModal(true) },
            onDriverHistory: (slip) => { setSelectedSlipForDriverHistory(slip); setShowDriverHistoryModal(true) },
            onViewDriverHistory: (slip) => setSlipForDriverHistoryView(slip),
            onReadyToSend: handleOpenReadyToSend,
            onAddStage: (slip) => router.push(`/add-new-stage?sourceSlipId=${slip.id}`),
            onSendBack: (slip) => { setSelectedSlipForSendBackToOffice(slip); setShowSendBackToOfficeModal(true) },
            onRush: handleOpenRushCase,
            onCancel: (slip) => { setSelectedSlipForCancel(slip); setCancelSlipModalOpen(true) },
            onDelete: (slip) => { setSelectedSlipForDelete(slip); setDeleteSlipModalOpen(true) },
            onRestore: (slip) => { setSelectedSlipForRestore(slip); setRestoreSlipModalOpen(true) },
            onUndoLocation: allowUndoLocation
              ? (slip) => { setSelectedSlipForUndoLocation(slip); setUndoLocationModalOpen(true) }
              : undefined,
            onTogglePan: allowPanToggle
              ? (slip) => { void handleTogglePan(slip) }
              : undefined,
            // Same lab-admin gate as Undo location; the API enforces it too.
            onFinalizeArchInvoice: allowUndoLocation
              ? (slip) => {
                  if (slip.caseId == null) return
                  setFinalizeArchTarget({
                    caseId: slip.caseId,
                    caseNumber: slip.caseNumber,
                    patient: slip.patient,
                    arch: slip.productType === "Upper" || slip.productType === "Lower" ? slip.productType : undefined,
                  })
                }
              : undefined,
          }}
          canPrintStatement={(row) => canViewBilling && canPrintStatement(row)}
          canSendBack={canSendBackToOffice}
          canCancelCase={canCancelCase}
          canDeleteCase={canDeleteCase}
          allowUndoLocation={allowUndoLocation}
          allowPanToggle={allowPanToggle}
          canOverridePanColor={canOverridePanColor}
          currentUserId={user?.id ?? null}
          onBulkPrintDriverLabel={() => void openDriverLabelModal(selected)}
          // Multiple paper slip print disabled from listing
          // onBulkPrintPaperSlip={handleBulkPrintPaperSlip}
          printMenuRow={printDropdownOpen}
          moreMenuRow={menuRow}
          onPrintMenuRowChange={setPrintDropdownOpen}
          onMoreMenuRowChange={setMenuRow}
          currentPage={currentPage}
          totalPages={maxPage}
          totalCount={totalListingCount}
          itemsPerPage={itemsPerPage}
          onItemsPerPageChange={(value) => { setItemsPerPage(value); setCurrentPage(1) }}
          onPageChange={setCurrentPage}
          sortKey={sortKey}
          sortDirection={sortDirection}
          onSortChange={handleSortChange}
          rushCasePanColor={rushCasePanColor}
        />

        {/* Archive Confirm */}
        <Dialog open={archiveConfirm !== null} onOpenChange={(v) => { if (!v) setArchiveConfirm(null) }}>
          <DialogContent>
            <DialogHeader><DialogTitle>Archive Case</DialogTitle></DialogHeader>
            <div className="py-2">Are you sure you want to archive {archiveConfirm === -1 ? "the selected cases" : "this case"}?</div>
            <div className="flex justify-end gap-2 mt-4">
              <Button variant="ghost" onClick={() => setArchiveConfirm(null)}>Cancel</Button>
              <Button variant="destructive" onClick={() => setArchiveConfirm(null)}>Archive</Button>
            </div>
          </DialogContent>
        </Dialog>

        <SlipAttachmentBrowserDialog
          open={showAttachModal && !!selectedCaseForAttachment}
          onClose={() => { setShowAttachModal(false); setSelectedCaseForAttachment(null) }}
          caseId={selectedCaseForAttachment?.caseId}
          slipId={selectedCaseForAttachment?.slipId}
          caseNumber={selectedCaseForAttachment?.caseNumber}
          doctorName={selectedCaseForAttachment?.doctor}
          patientName={selectedCaseForAttachment?.patient}
          isCaseSubmitted={false}
          onAttached={refreshCurrentListing}
        />

        {selectedSlipForDateChange && (
          <ChangeDateModal
            open={showChangeDateModal}
            onClose={() => { setShowChangeDateModal(false); setSelectedSlipForDateChange(null) }}
            patient={selectedSlipForDateChange.patient}
            stage={selectedSlipForDateChange.product || "Unknown Stage"}
            deliveryDate={selectedSlipForDateChange.dueDate}
            deliveryTime={selectedSlipForDateChange.dueTime || "17:00"}
            deliveryTimeRaw={selectedSlipForDateChange.dueTime}
            slipId={selectedSlipForDateChange.id}
            history={[]}
            onSaved={refreshSlipsAfterCustomDeliveryDate}
          />
        )}

        <ReadyToSendModal
          open={showReadyToSendModal}
          onClose={() => { if (!readyToSendSubmitting) { setShowReadyToSendModal(false); setReadyToSendSlip(null) } }}
          onConfirm={handleConfirmReadyToSend}
          submitting={readyToSendSubmitting}
          slipId={readyToSendSlip?.id ?? 0}
          office={readyToSendSlip?.officeCode}
          patientName={readyToSendSlip?.patient}
          slipNumber={readyToSendSlip?.slipNumber}
          location={readyToSendSlip?.location}
          title="Ready to send"
          signatureRequired={readyToSendRequired}
          photoEnabled={readyToSendPhotoEnabled}
          photoRequired={readyToSendPhotoRequired}
        />

        {(() => {
          const rushSlots = addonInputs?.rushArchSlots ?? []
          const hasMax = rushSlots.some((s) => s.arch === "maxillary" && s.isRushed)
          const hasMand = rushSlots.some((s) => s.arch === "mandibular" && s.isRushed)
          return (
            <RushRequestModal
              isOpen={showRushModal && rushSlots.length > 0}
              onClose={() => { setShowRushModal(false); setSelectedSlipForRush(null); setAddonInputs(null); setRushCaseSchedule(null); setLabBusinessHours(null) }}
              onConfirm={handleConfirmRushCase}
              isRushed={(addonInputs?.slipIsRush ?? false) || rushSlots.some((s) => s.isRushed)}
              existingRushDate={rushSlots.find((s) => s.existingRushDate)?.existingRushDate}
              onRemoveRush={handleRemoveRushCase}
              onRemoveRushByKey={() => { void handleRemoveRushCase() }}
              maxRushed={hasMax}
              maxExistingRushDate={rushSlots.find((s) => s.arch === "maxillary")?.existingRushDate}
              mandRushed={hasMand}
              mandExistingRushDate={rushSlots.find((s) => s.arch === "mandibular")?.existingRushDate}
              onRemoveMaxRush={hasMax ? handleRemoveRushCase : undefined}
              onRemoveMandRush={hasMand ? handleRemoveRushCase : undefined}
              archSlots={rushSlots}
              mirrorRushAcrossArches={virtualSlipRushSlotsShareProduct(rushSlots)}
              hasMaxillary={rushSlots.length > 0 ? rushSlots.some((s) => s.arch === "maxillary") : undefined}
              hasMandibular={rushSlots.length > 0 ? rushSlots.some((s) => s.arch === "mandibular") : undefined}
              product={{
                name: rushSlots[0]?.productName ?? selectedSlipForRush?.product ?? "Case",
                stage: rushSlots[0]?.stageName ?? selectedSlipForRush?.product ?? "Unknown Stage",
                deliveryDate: addonInputs?.deliveryDateIso || selectedSlipForRush?.dueDate || "",
                price: rushSlots.reduce((sum, s) => sum + (s.price ?? 0), 0),
              }}
              rushCaseSchedule={rushCaseSchedule}
              labBusinessHours={labBusinessHours}
            />
          )
        })()}

        <SendCaseBackToOfficeModal
          open={showSendBackToOfficeModal}
          onClose={() => { if (sendBackToOfficeSubmitting) return; setShowSendBackToOfficeModal(false); setSelectedSlipForSendBackToOffice(null) }}
          onConfirm={handleConfirmSendBackToOffice}
          loading={sendBackToOfficeSubmitting}
        />

        <UndoLocationConfirmModal
          open={undoLocationModalOpen}
          onClose={() => {
            if (undoLocationSubmitting) return
            setUndoLocationModalOpen(false)
            setSelectedSlipForUndoLocation(null)
          }}
          onConfirm={handleConfirmUndoLocation}
          loading={undoLocationSubmitting}
          slipNumber={selectedSlipForUndoLocation?.slipNumber}
          patientName={selectedSlipForUndoLocation?.patient}
          preview={
            selectedSlipForUndoLocation
              ? buildSlipUndoLocationPreview({
                  locationId: selectedSlipForUndoLocation.locationId,
                  location: selectedSlipForUndoLocation.location,
                  status: selectedSlipForUndoLocation.status,
                })
              : null
          }
        />

        {cancellationBillingDialog}
        <FinalizeArchInvoiceDialog target={finalizeArchTarget} onClose={() => setFinalizeArchTarget(null)} />

        <CaseActionModal
          open={cancelSlipModalOpen}
          onClose={() => { if (cancelSlipSubmitting) return; setCancelSlipModalOpen(false); setSelectedSlipForCancel(null) }}
          onSubmit={handleConfirmCancelCase}
          actionType="cancel"
          title="Cancel Case"
          description="You are cancelling this case. This action cannot be undone and will mark the case as inactive."
          icon={<X />}
          iconBgColor="#fdecec"
          iconColor="#D32F2F"
          buttonText={cancelSlipSubmitting ? "Cancelling..." : "Cancel Case"}
          buttonColor="error"
          reasonPlaceholder="Please provide a reason for case cancellation."
          warning="This action cannot be undone and will archive the case."
          officeName={selectedSlipForCancel?.officeCode}
          patientName={selectedSlipForCancel?.patient}
        />

        <CaseActionModal
          open={deleteSlipModalOpen}
          onClose={() => { if (deleteSlipSubmitting) return; setDeleteSlipModalOpen(false); setSelectedSlipForDelete(null) }}
          onSubmit={handleConfirmDeleteSlip}
          actionType="delete"
          title="Delete Slip"
          description="You are soft-deleting this slip. It will be hidden from active listings and can be viewed with the Deleted filter."
          icon={<X />}
          iconBgColor="#f3f4f6"
          iconColor="#374151"
          buttonText={deleteSlipSubmitting ? "Deleting..." : "Delete Slip"}
          buttonColor="error"
          reasonPlaceholder="Please provide a reason for deleting this slip."
          warning="Soft-deleted slips stay recoverable via the Deleted filter."
          officeName={selectedSlipForDelete?.officeCode}
          patientName={selectedSlipForDelete?.patient}
        />

        <CaseActionModal
          open={restoreSlipModalOpen}
          onClose={() => { if (restoreSlipSubmitting) return; setRestoreSlipModalOpen(false); setSelectedSlipForRestore(null) }}
          onSubmit={handleConfirmRestoreSlip}
          actionType="restore"
          title="Restore Slip"
          description="You are restoring this deleted slip back to In Progress."
          icon={<X />}
          iconBgColor="#E8F5E9"
          iconColor="#43A047"
          buttonText={restoreSlipSubmitting ? "Restoring..." : "Restore to In Progress"}
          buttonColor="success"
          reasonPlaceholder="Optional reason for restoring this slip."
        />

        <CaseActionModal
          open={holdSlipModalOpen}
          onClose={() => { if (holdSlipSubmitting) return; setHoldSlipModalOpen(false); setSelectedSlipForHold(null) }}
          onSubmit={handleConfirmHoldCase}
          actionType="hold"
          title="Put Case On Hold"
          description="You are putting this case on hold. The delivery date will be paused and adjusted when the case is resumed based on remaining days."
          icon={<VirtualSlipPauseIcon className="h-7 w-7" />}
          iconBgColor="#FFF3DF"
          iconColor="#FFB400"
          buttonText={holdSlipSubmitting ? "Saving…" : "Put case on hold"}
          buttonColor="warning"
          reasonPlaceholder="Please provide a reason for putting case on hold."
          officeName={selectedSlipForHold?.officeCode}
          patientName={selectedSlipForHold?.patient}
        />

        <SlipDriverHistoryViewModal
          open={slipForDriverHistoryView != null}
          onClose={() => setSlipForDriverHistoryView(null)}
          slipId={slipForDriverHistoryView?.id ?? 0}
          caseId={slipForDriverHistoryView?.caseId}
          office={slipForDriverHistoryView?.officeCode}
          code={slipForDriverHistoryView?.officeCode}
          patient={slipForDriverHistoryView?.patient}
          pan={slipForDriverHistoryView?.pan}
          caseNo={slipForDriverHistoryView?.caseNumber}
        />

        <DriverHistoryModal
          isOpen={showDriverHistoryModal}
          onClose={() => setShowDriverHistoryModal(false)}
          slip={selectedSlipForDriverHistory}
        />

        <AddOnsModal
          isOpen={showAddOnsModal}
          onClose={() => { setShowAddOnsModal(false); setAddonInputs(null) }}
          onAddAddOns={() => {}}
          labId={0}
          productId=""
          arch="maxillary"
          products={addonInputs?.addonProducts ?? []}
          archSlots={addonInputs?.addonArchSlots ?? []}
          slipId={selectedSlipForAddOns?.id}
          onSlipAddonsSaved={refreshCurrentListing}
        />

        <CallLogModal
          isOpen={showCallLogModal}
          onClose={() => setShowCallLogModal(false)}
          slipNumber={selectedSlipForCallLog?.id ? String(selectedSlipForCallLog.id) : ""}
        />

        <PrintPreviewModal
          isOpen={showPrintPreview}
          onClose={() => setShowPrintPreview(false)}
          caseData={selectedSlipForPrint ? {
            lab: (selectedSlipForPrint as any).labName || "",
            address: (selectedSlipForPrint as any).labAddress || "",
            office: selectedSlipForPrint.officeCode || "",
            doctor: selectedSlipForPrint.doctor || "",
            patient: selectedSlipForPrint.patient || "",
            pickupDate: (selectedSlipForPrint as any).pickupDate || "",
            panNumber: selectedSlipForPrint.pan || "",
            caseNumber: selectedSlipForPrint.caseNumber || "",
            slipNumber: selectedSlipForPrint.slipNumber || String(selectedSlipForPrint.id),
            products: (selectedSlipForPrint as any).products || [],
            contact: (selectedSlipForPrint as any).labContact || "",
            email: (selectedSlipForPrint as any).labEmail || "",
          } : { lab: "", address: "", office: "", doctor: "", patient: "", pickupDate: "", panNumber: "", caseNumber: "", slipNumber: "", products: [], contact: "", email: "" }}
        />

        <DriverLabelSheetModal
          isOpen={showDriverLabelModal}
          onClose={() => setShowDriverLabelModal(false)}
          slips={driverLabelSlips}
          loading={driverLabelLoading}
        />
      </main>
    </div>
  )
}
