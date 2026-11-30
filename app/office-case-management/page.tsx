"use client"

import { useState, useMemo, useEffect, useCallback } from "react"
import { createPortal } from "react-dom"
import { useRouter } from "next/navigation"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { X } from "lucide-react"
import { useOfficeSlipContext, type UISlip } from "@/contexts/office-slip-context"
import { SlipProvider, useSlipContext } from "@/app/lab-case-management/SlipContext"
import { useSlipCreation } from "@/contexts/slip-creation-context"
import { usePermissionCapabilities } from "@/hooks/use-permission-capabilities"
import SlipAttachmentBrowserDialog from "@/components/slip-attachment-browser-dialog"
import DriverHistoryModal from "@/components/driver-history-modal"
import ReadyToSendModal from "@/components/ready-to-send-modal"
import { useSignatureRequirementSettings } from "@/hooks/use-signature-requirement-settings"
import AddOnsModal from "@/components/add-ons-modal"
import { buildVirtualSlipAddonInputs, type VirtualSlipAddonInputs } from "@/lib/virtual-slip-addon-inputs"
import CallLogModal from "@/components/call-log-modal"
import PrintDriverTagsModal from "@/components/print-driver-tags-modal"
import CaseActionModal from "@/components/CaseActionModal"
import { useToast } from "@/components/ui/use-toast"
import { useAdvancedBillingSearchMutation, useGenerateVirtualStatementMutation } from "@/lib/redux/api/billingApi"
import { findBillingInvoiceIdFromSearchResults, resolveCaseStatementBillingId } from "@/lib/case-statement-print"
import {
  SLIP_LISTING_DEFAULT_PER_PAGE,
} from "@/app/lab-case-management/lab-slip-listing-constants"
import {
  SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS,
} from "@/lib/slip-listing-filter-select"
import { slipCanHold, SLIP_HOLD_REQUIRES_IN_LAB_MESSAGE } from "@/lib/slip-location"
import { VirtualSlipPauseIcon } from "@/components/virtual-slip/VirtualSlipPauseIcon"
import { SearchableSelect } from "@/components/ui/searchable-select"
import { useConnectedOfficesOrLabs } from "@/hooks/use-connected-offices"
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
import { V3CaseWidget } from "@/app/lab-case-management/components/V3CaseWidget"
import type { SortDirection } from "@/app/lab-case-management/components/V3CaseTable"
import type { ColumnKey } from "@/app/lab-case-management/components/V3FilterBar"
import type { V2CaseRowData } from "@/app/lab-case-management/v2/case-table-types"

/** Adapts office's UISlip (from useOfficeSlipContext) to the shared V3 table's row shape. */
function toCaseRowData(slip: UISlip): V2CaseRowData {
  return {
    id: slip.id,
    createdAt: slip.createdAt,
    caseId: slip.caseId,
    caseNumber: slip.caseNumber,
    billingId: slip.billingId,
    slipNumber: slip.slipNumber,
    pan: slip.pan,
    panColorStyle: slip.panColorStyle,
    officeCode: slip.officeCode,
    labLogoUrl: slip.labLogoUrl,
    patient: slip.patient,
    product: slip.product,
    status: slip.status,
    rush: slip.rush,
    location: slip.location,
    locationId: slip.locationId,
    newStageEligible: slip.newStageEligible,
    attachment: slip.attachment,
    dueDate: slip.dueDate,
    doctor: slip.doctorName,
    productNames: slip.productNames,
    stageNames: slip.stageNames,
  }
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
    case "dueDate": {
      if (!row.dueDate) return Number.POSITIVE_INFINITY
      const time = new Date(row.dueDate).getTime()
      return Number.isNaN(time) ? Number.POSITIVE_INFINITY : time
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
    const withinGroupSorted = key ? sortRows(rows, key, direction, false) : rows
    return [...withinGroupSorted].sort((a, b) => locationSequenceValue(a) - locationSequenceValue(b))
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

function canPrintStatement(row: { billingId?: number | null }): boolean {
  return typeof row.billingId === "number" && Number.isFinite(row.billingId)
}

function OfficeCaseManagementPage() {
  const { toast } = useToast()
  const router = useRouter()

  const [search, setSearch] = useState("")
  const [selectedLocations, setSelectedLocations] = useState<string[]>(
    () => loadSlipListingLocationFilters("office") ?? [],
  )
  const [selectedStatuses, setSelectedStatuses] = useState<string[]>(
    () => loadSlipListingStatusFilters("office") ?? [],
  )
  const [currentPage, setCurrentPage] = useState(1)
  const [listingPageReady, setListingPageReady] = useState(false)
  const [itemsPerPage, setItemsPerPage] = useState(SLIP_LISTING_DEFAULT_PER_PAGE)
  const [selected, setSelected] = useSlipListingSelection("office")
  const [menuRow, setMenuRow] = useState<number | null>(null)
  const [archiveConfirm, setArchiveConfirm] = useState<number | null>(null)
  const [printDropdownOpen, setPrintDropdownOpen] = useState<number | null>(null)
  const [showAdvancedFilter, setShowAdvancedFilter] = useState(false)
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
  const [showDriverHistoryModal, setShowDriverHistoryModal] = useState(false)
  const [selectedSlipForDriverHistory, setSelectedSlipForDriverHistory] = useState<V2CaseRowData | null>(null)
  const [showAddOnsModal, setShowAddOnsModal] = useState(false)
  const [selectedSlipForAddOns, setSelectedSlipForAddOns] = useState<V2CaseRowData | null>(null)
  const [addonInputs, setAddonInputs] = useState<VirtualSlipAddonInputs | null>(null)
  const [showCallLogModal, setShowCallLogModal] = useState(false)
  const [selectedSlipForCallLog, setSelectedSlipForCallLog] = useState<V2CaseRowData | null>(null)
  const [showPrintDriverTags, setShowPrintDriverTags] = useState(false)
  const [selectedSlipForDriverTags, setSelectedSlipForDriverTags] = useState<V2CaseRowData | null>(null)
  const [showReadyToSendModal, setShowReadyToSendModal] = useState(false)
  const [readyToSendSlip, setReadyToSendSlip] = useState<V2CaseRowData | null>(null)
  const [readyToSendSubmitting, setReadyToSendSubmitting] = useState(false)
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

  const {
    readyToSendRequired,
    readyToSendPhotoEnabled,
    readyToSendPhotoRequired,
  } = useSignatureRequirementSettings(showReadyToSendModal)

  // Office listing always loads connected labs (non-lab_admin role path).
  const { officesAsLabs: connectedLabs } = useConnectedOfficesOrLabs("office_admin", {
    enabled: showAdvancedFilter,
    includeOnHold: true,
  })

  const { slips: officeSlips, loading, pagination, fetchOfficeSlips } = useOfficeSlipContext()
  const { fetchDriverPrintData, readyToSend } = useSlipContext()
  const { fetchProductAddons, cancelSlip, softDeleteSlip, restoreSlip, holdSlip } = useSlipCreation()
  const { canCancelCase, canDeleteCase, canViewBilling } = usePermissionCapabilities()
  const [advancedBillingSearch] = useAdvancedBillingSearchMutation()
  const [generateVirtualStatement] = useGenerateVirtualStatementMutation()

  const slips = useMemo(() => officeSlips.map(toCaseRowData), [officeSlips])

  const debouncedSearch = useDebounce(search, 400)

  useEffect(() => {
    saveSlipListingLocationFilters("office", selectedLocations)
  }, [selectedLocations])

  useEffect(() => {
    saveSlipListingStatusFilters("office", selectedStatuses)
  }, [selectedStatuses])

  useEffect(() => {
    setCurrentPage(loadSlipListingPage("office"))
    setListingPageReady(true)
  }, [])

  useEffect(() => {
    if (!listingPageReady) return
    saveSlipListingPage("office", currentPage)
  }, [listingPageReady, currentPage])

  useEffect(() => {
    if (!listingPageReady) return
    const customerId = resolveListingCustomerId()
    if (!customerId) return
    void fetchOfficeSlips(customerId, currentPage, itemsPerPage, {
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
    })
  }, [listingPageReady, fetchOfficeSlips, currentPage, itemsPerPage, selectedStatuses])

  const allDoctors = useMemo(() => Array.from(new Set(slips.map((s) => s.doctor || "Unknown"))), [slips])
  const allProductNames = useMemo(() => {
    const names = new Set<string>()
    slips.forEach((slip) => {
      ;(slip.productNames || []).forEach((name) => {
        const normalized = name.trim()
        if (!normalized || /^(upper|lower)$/i.test(normalized)) return
        names.add(normalized)
      })
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [slips])
  const allStages = useMemo(() => {
    const names = new Set<string>()
    slips.forEach((slip) => {
      ;(slip.stageNames || []).forEach((name) => {
        const normalized = name.trim()
        if (normalized) names.add(normalized)
      })
    })
    return Array.from(names).sort((a, b) => a.localeCompare(b))
  }, [slips])

  const labFilterOptions = useMemo(() => {
    const fromConnections = connectedLabs
      .map((lab) => {
        const value = (lab.name || "").trim()
        if (!value) return null
        return { value, label: value }
      })
      .filter((option): option is { value: string; label: string } => Boolean(option))

    const seen = new Set(fromConnections.map((option) => option.value))
    const fromSlips = Array.from(new Set(slips.map((s) => s.officeCode).filter(Boolean)))
      .filter((name) => name && !seen.has(name))
      .map((name) => ({ value: name, label: name }))

    return [
      { value: "All", label: "All Labs" },
      ...fromConnections,
      ...fromSlips,
    ]
  }, [connectedLabs, slips])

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
    const q = debouncedSearch.trim().toLowerCase()
    const filtered = slips.filter((slip) => {
      if (q) {
        const haystack = `${slip.patient} ${slip.product} ${slip.doctor ?? ""} ${slip.caseNumber ?? ""} ${slip.slipNumber ?? ""}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      if (selectedLocations.length > 0 && !selectedLocations.includes(String(slip.locationId ?? ""))) {
        return false
      }
      if (officeFilter !== "All" && slip.officeCode !== officeFilter) return false
      if (doctorFilter !== "All" && slip.doctor !== doctorFilter) return false
      if (stageFilter !== "All" && !(slip.stageNames || []).includes(stageFilter)) return false
      if (productType !== "All" && !(slip.productNames || []).includes(productType)) return false
      if (showWithAttachments && !slip.attachment) return false
      return true
    })
    return sortRows(filtered, sortKey, sortDirection, selectedLocations.length === 0)
  }, [slips, debouncedSearch, selectedLocations, officeFilter, doctorFilter, stageFilter, productType, showWithAttachments, sortKey, sortDirection])

  const handleSortChange = useCallback((key: ColumnKey) => {
    if (sortKey === key) {
      setSortDirection((currentDirection) => (currentDirection === "asc" ? "desc" : "asc"))
    } else {
      setSortKey(key)
      setSortDirection("asc")
    }
  }, [sortKey])

  const totalListingCount = pagination?.total ?? slips.length
  const maxPage = Math.max(1, pagination?.last_page ?? 1)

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
    setProductType("All")
    setDoctorFilter("All")
    setStageFilter("All")
    setOfficeFilter("All")
    setShowWithAttachments(false)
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
    const customerId = resolveListingCustomerId()
    if (!customerId) return
    void fetchOfficeSlips(customerId, currentPage, itemsPerPage, {
      statuses: selectedStatuses.length > 0 ? selectedStatuses : undefined,
    })
  }, [fetchOfficeSlips, currentPage, itemsPerPage, selectedStatuses])

  const loadAddonInputsForSlip = useCallback(async (slipId: number) => {
    setAddonInputs(null)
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
    } catch {
      setAddonInputs(null)
    }
  }, [])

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
      let billingId = resolveCaseStatementBillingId(slip)

      if (billingId == null && slip.caseNumber) {
        try {
          const searchResult = await advancedBillingSearch({
            search: slip.slipNumber || slip.caseNumber || slip.patient || undefined,
            case_number: slip.caseNumber,
            patient_name: slip.patient || undefined,
            per_page: 20,
            page: 1,
          }).unwrap()
          billingId = findBillingInvoiceIdFromSearchResults(searchResult.data ?? [], {
            slipNumber: slip.slipNumber,
            caseNumber: slip.caseNumber,
            patient: slip.patient,
          })
        } catch {
          billingId = null
        }
      }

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

  const handleConfirmCancelCase = async (reason: string) => {
    if (!selectedSlipForCancel?.id || !reason.trim()) return
    setCancelSlipSubmitting(true)
    try {
      const res = await cancelSlip(selectedSlipForCancel.id, reason.trim())
      toast({ title: "Case cancelled", description: res?.message ?? "The case was cancelled successfully.", duration: 3000 })
      setCancelSlipModalOpen(false); setSelectedSlipForCancel(null); refreshCurrentListing()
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

  const handleDriverPrint = async (slip: V2CaseRowData, slots: number[]) => {
    try {
      const data = await fetchDriverPrintData([slip.id])
      if (!data?.slips?.length) { alert("Failed to fetch driver print data."); return }
      openDriverLabelsWindow(data.slips[0], slots)
    } catch { alert("Failed to generate driver labels.") }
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

  const handleBulkDriverPrint = async () => {
    if (!selected.length) {
      toast({ title: "No slips selected", description: "Please select slips to print.", variant: "destructive" })
      return
    }
    try {
      const data = await fetchDriverPrintData(selected)
      if (!data?.slips?.length) {
        toast({ title: "Failed to fetch driver print data.", variant: "destructive" })
        return
      }
      const allSlots = Array.from({ length: 8 }, (_, i) => i)
      data.slips.forEach((driverSlip, index) => {
        setTimeout(() => openDriverLabelsWindow(driverSlip, allSlots), index * 500)
      })
    } catch {
      toast({ title: "Failed to bulk print driver labels.", variant: "destructive" })
    }
  }

  const openDriverLabelsWindow = (driverSlip: any, selectedSlots: number[]) => {
    const iframe = document.createElement("iframe")
    iframe.style.cssText = "position:absolute;left:-9999px;width:0;height:0;border:none"
    document.body.appendChild(iframe)
    const content = Array.from({ length: 8 }, (_, i) =>
      selectedSlots.includes(i)
        ? `<div class="driver-label"><div class="header"><div><div class="bold">${driverSlip.lab_name || ""}</div><div>OFC: ${driverSlip.office_code || ""}</div><div>PT: ${driverSlip.pt_name || ""}</div><div>DR: ${driverSlip.doctor_name || ""}</div></div><div class="qr"><img src="${driverSlip.qr_code || ""}" /></div></div><div class="body"><div>Stage: ${driverSlip.stage_code || ""} PAN#: ${driverSlip.case_pan_number || ""}</div><div>CASE#: ${driverSlip.case_number || ""} SLIP#: ${driverSlip.slip_number || ""}</div></div></div>`
        : '<div class="empty"></div>'
    ).join("")
    const html = `<!DOCTYPE html><html><head><style>body{margin:0;padding:20px;font-family:Arial,sans-serif}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:15px}.driver-label{border:2px solid #000;padding:12px;min-height:200px}.empty{border:none}.bold{font-weight:bold}.header{display:flex;justify-content:space-between}.qr img{width:58px;height:58px}.body{border-top:1px solid #ccc;margin-top:10px;padding-top:6px;font-size:11px}@media print{body{margin:0}}</style></head><body><div class="grid">${content}</div><script>setTimeout(()=>{window.print()},500)<\/script></body></html>`
    const doc = iframe.contentDocument || iframe.contentWindow?.document
    if (doc) { doc.open(); doc.write(html); doc.close() }
    setTimeout(() => { if (document.body.contains(iframe)) document.body.removeChild(iframe) }, 5000)
  }

  const advancedFilterContent = showAdvancedFilter ? (
    <div className="border-b border-[#e5e7eb] bg-white px-4 py-4">
      <div className="mb-3 flex items-center justify-between">
        <h3 className="text-sm font-medium text-gray-900">Advanced Filters</h3>
        <Button
          variant="ghost"
          size="sm"
          className="text-blue-600 hover:text-blue-700"
          onClick={handleClearAdvancedFilters}
        >
          Clear all Filters
        </Button>
      </div>

      <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-3">
        <SearchableSelect
          value={officeFilter}
          onValueChange={(value) => setOfficeFilter(value || "All")}
          placeholder="All Labs"
          searchPlaceholder="Search labs..."
          emptyMessage="No labs found."
          className={SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}
          options={labFilterOptions}
        />

        <SearchableSelect
          value={productType}
          onValueChange={(value) => setProductType(value || "All")}
          placeholder="All products"
          searchPlaceholder="Search products..."
          emptyMessage="No products found."
          className={SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}
          options={productFilterOptions}
        />

        <Select value={stageFilter} onValueChange={setStageFilter}>
          <SelectTrigger className={SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}>
            <SelectValue placeholder="All Stages" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="All">All Stages</SelectItem>
            {allStages.map((stage) => (
              <SelectItem key={stage} value={stage}>{stage}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <SearchableSelect
          value={doctorFilter}
          onValueChange={(value) => setDoctorFilter(value || "All")}
          placeholder="All Doctors"
          searchPlaceholder="Search doctors..."
          emptyMessage="No doctors found."
          className={SLIP_LISTING_ADVANCED_FILTER_SELECT_TRIGGER_CLASS}
          options={doctorFilterOptions}
        />

        <label className="flex items-center gap-2 text-base">
          <span className="relative">
            <input
              type="checkbox"
              checked={showWithAttachments}
              onChange={(e) => setShowWithAttachments(e.target.checked)}
              className="sr-only"
            />
            <span className={`block h-6 w-11 rounded-full transition-colors ${showWithAttachments ? "bg-blue-600" : "bg-gray-300"}`}>
              <span className={`block h-5 w-5 translate-y-0.5 rounded-full bg-white shadow transition-transform ${showWithAttachments ? "translate-x-5" : "translate-x-0.5"}`} />
            </span>
          </span>
          Show only cases with attachments
        </label>
      </div>
    </div>
  ) : null

  return (
    <div className="min-h-screen">
      <main className="w-full px-4 pb-8">
        <V3CaseWidget
          listingProfile="office"
          search={search}
          onSearchChange={setSearch}
          onSearchEnter={() => {
            if (slipsPage.length === 1) {
              router.push(buildVirtualSlipV2Path(slipsPage[0].caseId, slipsPage[0].id))
            }
          }}
          onAdvancedFilterClick={() => setShowAdvancedFilter((open) => !open)}
          advancedFilterActive={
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
            onPrintDriverLabel: (slip) => { setSelectedSlipForDriverTags(slip); setShowPrintDriverTags(true) },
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
            onChangeDueDate: () => {},
            onDriverHistory: (slip) => { setSelectedSlipForDriverHistory(slip); setShowDriverHistoryModal(true) },
            onReadyToSend: handleOpenReadyToSend,
            onAddStage: (slip) => router.push(`/add-new-stage?sourceSlipId=${slip.id}`),
            onSendBack: () => {},
            onRush: () => {},
            onCancel: (slip) => { setSelectedSlipForCancel(slip); setCancelSlipModalOpen(true) },
            onDelete: (slip) => { setSelectedSlipForDelete(slip); setDeleteSlipModalOpen(true) },
            onRestore: (slip) => { setSelectedSlipForRestore(slip); setRestoreSlipModalOpen(true) },
          }}
          canPrintStatement={(row) => canViewBilling && canPrintStatement(row)}
          canSendBack={() => false}
          canCancelCase={canCancelCase}
          canDeleteCase={canDeleteCase}
          officeProfile
          onBulkPrintDriverLabel={() => void handleBulkDriverPrint()}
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
          rushCasePanColor={null}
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

        <PrintDriverTagsModal
          isOpen={showPrintDriverTags}
          slip={selectedSlipForDriverTags}
          onClose={() => setShowPrintDriverTags(false)}
          onRegularPrint={async (slip, allSlots) => { if (slip) await handleDriverPrint(slip, allSlots.map((v, i) => v ? i : -1).filter((i) => i !== -1)) }}
          onGenerateLabels={async (slip, selectedSlots) => { if (slip) await handleDriverPrint(slip, selectedSlots.map((v, i) => v ? i : -1).filter((i) => i !== -1)) }}
        />
      </main>
    </div>
  )
}

export default function OfficeCaseManagementPageWrapper() {
  return (
    <SlipProvider>
      <OfficeCaseManagementPage />
    </SlipProvider>
  )
}
