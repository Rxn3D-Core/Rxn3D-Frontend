"use client"

import { useState, useEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Search, Edit, TrashIcon, Package, Link as LinkIcon, MoreVertical, ArrowUpDown, Info } from 'lucide-react'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { LoadingDots } from "@/components/ui/loading-dots"
import { useLanguage } from "@/contexts/language-context"
import { useTranslation } from "react-i18next"
import { useAuth } from "@/contexts/auth-context"
import { CreateRetentionOptionModal } from "@/components/product-management/create-retention-option-modal"
import { LinkRetentionTypeModal } from "@/components/product-management/link-retention-type-modal"
import { LinkProductsModal } from "@/components/product-management/link-products-modal"
import { LinkRetentionModal } from "@/components/product-management/link-retention-modal"
import { getRetentionOptions, updateRetentionOptionStatus, deleteRetentionOption } from "@/services/retention-options-api"
import { DeleteConfirmationModal } from "@/components/ui/delete-confirmation-modal"
import { WarningActionModal } from "@/components/ui/warning-action-modal"
import { useItemUsageGuard } from "@/hooks/use-item-usage-guard"
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip"
import { useToast } from "@/hooks/use-toast"
import { getPrimaryRole } from "@/lib/get-primary-role"
import { normalizeRoleSlug } from "@/lib/role-utils"
import { TableNameWithImage } from "@/components/product-management/table-image-preview"

type SortField = "name" | "code" | "status" | "linked_retention"
type SortDirection = "asc" | "desc"

const getCustomerId = (user: any): number | null => {
  if (typeof window === "undefined") return null
  const storedCustomerId = localStorage.getItem("customerId")
  if (storedCustomerId) return parseInt(storedCustomerId, 10)
  if (user?.customers && user.customers.length > 0) return user.customers[0].id
  if (user?.customer_id) return user.customer_id
  if (user?.customer?.id) return user.customer.id
  return null
}

const getGlobalRetentionOptionTooltipData = (option: Record<string, unknown>) => {
  const legacy = option
  const globalConnection =
    typeof legacy.global_connection === "object" && legacy.global_connection !== null
      ? (legacy.global_connection as Record<string, unknown>)
      : null

  const connectedRaw: unknown =
    legacy.is_connected_to_global ?? globalConnection?.is_connected_to_global
  const connected =
    connectedRaw === true ||
    connectedRaw === 1 ||
    connectedRaw === "1" ||
    connectedRaw === "true" ||
    connectedRaw === "Yes"

  const globalIdRaw =
    legacy.global_relationship_id ??
    legacy.global_retention_option_id ??
    (typeof globalConnection?.global_retention_option_id === "number"
      ? globalConnection.global_retention_option_id
      : null)

  const globalName =
    (typeof legacy.global_retention_option_name === "string" ? legacy.global_retention_option_name.trim() : "") ||
    (typeof globalConnection?.global_retention_option_name === "string"
      ? (globalConnection.global_retention_option_name as string).trim()
      : "") ||
    (typeof globalConnection?.name === "string" ? (globalConnection.name as string).trim() : "") ||
    ""

  const imageUrl =
    (typeof legacy.sample_image_url === "string" ? legacy.sample_image_url.trim() : "") ||
    (typeof globalConnection?.sample_image_url === "string"
      ? (globalConnection.sample_image_url as string).trim()
      : "") ||
    ""

  const hasGlobalLink =
    connected ||
    (typeof globalIdRaw === "number" && globalIdRaw > 0) ||
    globalName.length > 0 ||
    imageUrl.length > 0
  if (!hasGlobalLink) return null

  return {
    name: globalName || (typeof legacy.name === "string" ? legacy.name : "Global retention option"),
    imageUrl: imageUrl || null,
  }
}

export default function RetentionOptionPage() {
  const [retentionOptions, setRetentionOptions] = useState<any[]>([])
  const [selectedOptions, setSelectedOptions] = useState<string[]>([])
  const [searchTerm, setSearchTerm] = useState("")
  const [searchInput, setSearchInput] = useState("")
  const [sortField, setSortField] = useState<SortField>("name")
  const [sortDirection, setSortDirection] = useState<SortDirection>("asc")
  const [showCreateModal, setShowCreateModal] = useState(false)
  const [entriesPerPage, setEntriesPerPage] = useState(20)
  const [currentPage, setCurrentPage] = useState(1)
  const [editOption, setEditOption] = useState<any | null>(null)
  const [isCopyingOption, setIsCopyingOption] = useState(false)
  const [loading, setLoading] = useState(false)
  const [pagination, setPagination] = useState({ total: 0, per_page: 20, last_page: 1, current_page: 1 })
  const [showLinkRetentionTypeModal, setShowLinkRetentionTypeModal] = useState(false)
  const [showLinkProductsModal, setShowLinkProductsModal] = useState(false)
  const [showLinkRetentionModal, setShowLinkRetentionModal] = useState(false)
  const [deleteOptionId, setDeleteOptionId] = useState<number | null>(null)
  const [showDeleteModal, setShowDeleteModal] = useState(false)
  const { currentLanguage } = useLanguage()
  const { t } = useTranslation()
  const { user } = useAuth()
  const customerId = getCustomerId(user)
  // RXN-89: live product-usage check before deactivate/delete
  const usageGuard = useItemUsageGuard("retention-option", { customerId })
  const primaryRole = normalizeRoleSlug(getPrimaryRole(user))
  const canManageRetentionOptions = primaryRole !== "lab_admin"

  // Debounce search input
  useEffect(() => {
    const timeoutId = setTimeout(() => {
      setSearchTerm(searchInput)
      setCurrentPage(1)
    }, 500)

    return () => clearTimeout(timeoutId)
  }, [searchInput])

  const fetchRetentionOptions = async () => {
    setLoading(true)
    try {
      const response = await getRetentionOptions({
        q: searchTerm || undefined,
        per_page: entriesPerPage,
        page: currentPage,
        order_by: sortField,
        sort_by: sortDirection,
        customer_id: customerId || undefined,
      })

      if (response.status && response.data) {
        setRetentionOptions(response.data.data || [])
        setPagination(response.data.pagination || {
          total: 0,
          per_page: entriesPerPage,
          last_page: 1,
          current_page: 1,
        })
      }
    } catch (error) {
      console.error("Failed to fetch retention options:", error)
      setRetentionOptions([])
      setPagination({
        total: 0,
        per_page: entriesPerPage,
        last_page: 1,
        current_page: 1,
      })
    } finally {
      setLoading(false)
    }
  }

  // Single debounced fetch effect
  const fetchTimerRef = useRef<NodeJS.Timeout | null>(null)
  useEffect(() => {
    if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current)
    fetchTimerRef.current = setTimeout(() => {
      fetchRetentionOptions()
    }, 50)
    return () => { if (fetchTimerRef.current) clearTimeout(fetchTimerRef.current) }
  }, [currentPage, entriesPerPage, searchTerm, sortField, sortDirection, customerId])

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDirection(sortDirection === "asc" ? "desc" : "asc")
    } else {
      setSortField(field)
      setSortDirection("asc")
    }
    setCurrentPage(1)
  }

  const handleSelectAll = (checked: boolean) => {
    if (checked) {
      setSelectedOptions(retentionOptions.map((r) => r.id.toString()))
    } else {
      setSelectedOptions([])
    }
  }

  const handleSelectOption = (optionId: string, checked: boolean) => {
    if (checked) {
      setSelectedOptions([...selectedOptions, optionId])
    } else {
      setSelectedOptions(selectedOptions.filter((id) => id !== optionId))
    }
  }

  const isAllSelected = retentionOptions.length > 0 && selectedOptions.length === retentionOptions.length

  const handleEntriesPerPageChange = (newEntriesPerPage: number) => {
    setEntriesPerPage(newEntriesPerPage)
    setCurrentPage(1)
  }

  const handleSearchClear = () => {
    setSearchInput("")
    setSearchTerm("")
    setCurrentPage(1)
  }

  const { toast } = useToast()

  const setRetentionOptionStatus = async (id: number, newStatus: 'Active' | 'Inactive') => {
    try {
      await updateRetentionOptionStatus(id, newStatus, customerId ?? undefined)
      
      toast({
        title: "Success",
        description: `Retention option status updated to ${newStatus}`,
      })
      
      // Refresh the list
      fetchRetentionOptions()
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to update retention option status",
        variant: "destructive",
      })
      return false
    }
  }

  const handleStatusToggle = (id: number, currentStatus: 'Active' | 'Inactive') => {
    if (!canManageRetentionOptions) return
    if (currentStatus !== 'Active') {
      void setRetentionOptionStatus(id, 'Active')
      return
    }
    // RXN-89: warn first when products use this retention option
    const option = retentionOptions.find((o: any) => o.id === id)
    void usageGuard.requestAction({
      itemId: id,
      itemName: option?.name || "",
      action: "deactivate",
      run: () => setRetentionOptionStatus(id, 'Inactive'),
    })
  }

  function handleEdit(option: any): void {
    if (!canManageRetentionOptions) return
    setIsCopyingOption(false)
    setEditOption(option)
    setShowCreateModal(true)
  }

  const handleDelete = (optionId: number) => {
    if (!canManageRetentionOptions) return
    const option = retentionOptions.find((o: any) => o.id === optionId)
    void usageGuard.requestAction({
      itemId: optionId,
      itemName: option?.name || "",
      action: "delete",
      run: () => deleteRetentionOptionNow(optionId),
      // Not used by any product: confirm as before
      onNotUsed: () => {
        setDeleteOptionId(optionId)
        setShowDeleteModal(true)
      },
    })
  }

  const deleteRetentionOptionNow = async (optionId: number) => {
    try {
      await deleteRetentionOption(optionId, customerId ?? undefined)
      toast({
        title: "Success",
        description: "Retention option deleted successfully",
      })
      fetchRetentionOptions()
    } catch (error: any) {
      toast({
        title: "Error",
        description: error.message || "Failed to delete retention option",
        variant: "destructive",
      })
      return false
    }
  }

  const confirmDelete = async () => {
    if (deleteOptionId != null) {
      try {
        await deleteRetentionOptionNow(deleteOptionId)
      } finally {
        setShowDeleteModal(false)
        setDeleteOptionId(null)
      }
    }
  }

  return (
    <div className="bg-white rounded-lg border border-gray-200 shadow-sm">
      {/* Page Title */}
      <div className="px-6 py-4 border-b border-gray-200 bg-gray-50/50">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-[#1162a8] rounded-lg">
            <Package className="h-5 w-5 text-white" />
          </div>
          <div>
            <h1 className="text-xl font-semibold text-gray-900">{t("Retention Options")}</h1>
            <p className="text-sm text-gray-500">{t("Manage retention options and configurations")}</p>
          </div>
        </div>
      </div>

      {/* Header Section */}
      <div className="px-4 sm:px-6 py-4 border-b border-gray-200">
        <div className="flex flex-col sm:flex-row gap-3 sm:justify-between sm:items-center">
          <div className="flex items-center gap-2">
            <span className="text-sm font-medium text-gray-700">{t("Show")}</span>
            <Select
              value={entriesPerPage.toString()}
              onValueChange={(value) => handleEntriesPerPageChange(Number(value))}
            >
              <SelectTrigger className="w-20 h-9 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="10">10</SelectItem>
                <SelectItem value="20">20</SelectItem>
                <SelectItem value="25">25</SelectItem>
                <SelectItem value="50">50</SelectItem>
                <SelectItem value="100">100</SelectItem>
              </SelectContent>
            </Select>
            <span className="text-sm text-gray-700">{t("entries")}</span>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 items-center">
            {canManageRetentionOptions ? (
              <>
                <Button
                  onClick={() => setShowLinkRetentionTypeModal(true)}
                  className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm transition-colors"
                >
                  <LinkIcon className="h-4 w-4 mr-2" />
                  {t("Link Retention type")}
                </Button>
                <Button
                  onClick={() => setShowLinkProductsModal(true)}
                  className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm transition-colors"
                >
                  <LinkIcon className="h-4 w-4 mr-2" />
                  {t("Link Product")}
                </Button>
                <Button
                  onClick={() => setShowLinkRetentionModal(true)}
                  className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 text-white px-4 py-2 rounded-lg text-sm font-medium shadow-sm transition-colors"
                >
                  <LinkIcon className="h-4 w-4 mr-2" />
                  {t("Link Retention")}
                </Button>
              </>
            ) : null}

            <div className="relative w-full sm:w-auto">
              <Search className="absolute left-3 top-1/2 transform -translate-y-1/2 h-4 w-4 text-gray-400" />
              <Input
                type="search"
                placeholder={t("Search Retention Option")}
                className="pl-10 pr-10 h-10 w-full sm:w-64 text-sm border-gray-300 focus:border-[#1162a8] focus:ring-[#1162a8]"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
              />
              {searchInput && (
                <button
                  onClick={handleSearchClear}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-600"
                >
                  ×
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Table Section */}
      <div className="relative">
        {loading && (
          <div className="absolute inset-0 bg-white/80 flex items-center justify-center z-10">
            <LoadingDots size="lg" />
          </div>
        )}

        <div className="overflow-x-auto">
          <Table className="w-full text-xs">
            <TableHeader>
              <TableRow className="bg-gray-50/80 hover:bg-gray-50">
                <TableHead className="w-10 pl-4 py-2">
                  {canManageRetentionOptions ? (
                    <Checkbox
                      checked={isAllSelected}
                      onCheckedChange={handleSelectAll}
                      className="border-gray-300 data-[state=checked]:bg-[#1162a8] data-[state=checked]:border-[#1162a8] h-4 w-4"
                    />
                  ) : null}
                </TableHead>
                <TableHead
                  className="font-semibold text-gray-900 py-2 px-2 cursor-pointer hover:text-[#1162a8] transition-colors"
                  onClick={() => handleSort("name")}
                >
                  <div className="flex items-center gap-1">
                    {t("Retention Option")}
                    <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
                  </div>
                </TableHead>
                <TableHead
                  className="font-semibold text-gray-900 py-2 px-2 cursor-pointer hover:text-[#1162a8] transition-colors"
                  onClick={() => handleSort("code")}
                >
                  <div className="flex items-center gap-1">
                    {t("Code")}
                    <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
                  </div>
                </TableHead>
                <TableHead
                  className="font-semibold text-gray-900 py-2 px-2 cursor-pointer hover:text-[#1162a8] transition-colors"
                  onClick={() => handleSort("linked_retention")}
                >
                  <div className="flex items-center gap-1">
                    {t("Linked Retention type")}
                    <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
                  </div>
                </TableHead>
                <TableHead
                  className="font-semibold text-gray-900 py-2 px-2 cursor-pointer hover:text-[#1162a8] transition-colors"
                  onClick={() => handleSort("status")}
                >
                  <div className="flex items-center gap-1">
                    {t("Status")}
                    <ArrowUpDown className="h-3.5 w-3.5 text-gray-400" />
                  </div>
                </TableHead>
                <TableHead className="font-semibold text-gray-900 py-2 px-2 text-center">
                  {t("Actions")}
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {retentionOptions.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-8 text-center">
                    <p className="text-gray-500 text-sm">
                      {t("No retention options found")}
                    </p>
                  </TableCell>
                </TableRow>
              ) : (
                retentionOptions.map((option, index) => (
                  <TableRow key={option.id} className={`border-b border-gray-100 hover:bg-gray-50/50 transition-colors ${index === 0 ? "bg-blue-50/30" : ""}`}>
                    <TableCell className="pl-4 py-2">
                      {canManageRetentionOptions ? (
                        <Checkbox
                          checked={selectedOptions.includes(option.id.toString())}
                          onCheckedChange={(checked) => handleSelectOption(option.id.toString(), checked as boolean)}
                          className="border-gray-300 data-[state=checked]:bg-[#1162a8] data-[state=checked]:border-[#1162a8] h-4 w-4"
                        />
                      ) : null}
                    </TableCell>
                    <TableCell className="py-2 px-2">
                      <TableNameWithImage src={option.image_url || option.sample_image_url} alt={option.name}>
                      <div className="flex items-center gap-1.5">
                        {(() => {
                          const tooltipData = getGlobalRetentionOptionTooltipData(option as Record<string, unknown>)
                          if (!tooltipData) {
                            return <span className="text-xs font-medium">{option.name}</span>
                          }
                          return (
                            <TooltipProvider delayDuration={120} skipDelayDuration={0}>
                              <Tooltip>
                                <div className="inline-flex flex-wrap items-center gap-2">
                                  <span className="text-xs font-medium">{option.name}</span>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700 hover:bg-emerald-100"
                                      title="Global retention option info"
                                    >
                                      <Info className="h-3 w-3" />
                                      Global
                                    </button>
                                  </TooltipTrigger>
                                </div>
                                <TooltipContent side="top" className="max-w-xs border border-gray-200 bg-white text-gray-900 shadow-md">
                                  <div className="space-y-2">
                                    <p className="text-xs font-semibold text-gray-700">Global retention option</p>
                                    {tooltipData.imageUrl ? (
                                      <div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded border border-gray-200 bg-gray-50">
                                        <img
                                          src={tooltipData.imageUrl}
                                          alt={String(tooltipData.name)}
                                          className="max-h-full max-w-full object-contain"
                                        />
                                      </div>
                                    ) : null}
                                    <p className="text-sm font-medium leading-tight">{tooltipData.name}</p>
                                  </div>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          )
                        })()}
                        {option.is_custom === 'No' && (
                          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" xmlns="http://www.w3.org/2000/svg" className="flex-shrink-0">
                            <path d="M13.3332 8.66664C13.3332 12 10.9998 13.6666 8.2265 14.6333C8.08128 14.6825 7.92353 14.6802 7.77984 14.6266C4.99984 13.6666 2.6665 12 2.6665 8.66664V3.99997C2.6665 3.82316 2.73674 3.65359 2.86177 3.52857C2.98679 3.40355 3.15636 3.33331 3.33317 3.33331C4.6665 3.33331 6.33317 2.53331 7.49317 1.51997C7.63441 1.39931 7.81407 1.33301 7.99984 1.33301C8.1856 1.33301 8.36527 1.39931 8.5065 1.51997C9.67317 2.53997 11.3332 3.33331 12.6665 3.33331C12.8433 3.33331 13.0129 3.40355 13.1379 3.52857C13.2629 3.65359 13.3332 3.82316 13.3332 3.99997V8.66664Z" stroke="#34C759" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                            <path d="M6 8.00033L7.33333 9.33366L10 6.66699" stroke="#34C759" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/>
                          </svg>
                        )}
                      </div>
                      </TableNameWithImage>
                    </TableCell>
                    <TableCell className="py-2 px-2">
                      <code className="bg-gray-100 px-1.5 py-0.5 rounded text-[10px] font-mono text-gray-800 inline-block">
                        {option.code || "-"}
                      </code>
                    </TableCell>
                    <TableCell className="py-2 px-2">
                      <div className="flex items-center gap-2">
                        {option.retentions && option.retentions.length > 0 ? (
                          <>
                            {option.retentions.slice(0, 2).map((type: any, idx: number) => (
                              <span key={idx} className="text-xs bg-gray-100 px-2 py-1 rounded">
                                {type.name || type}
                              </span>
                            ))}
                            {option.retentions.length > 2 && (
                              <Button variant="ghost" className="h-5 px-1.5 text-xs text-blue-600 hover:text-blue-700 hover:bg-blue-50">
                                +{option.retentions.length - 2}
                              </Button>
                            )}
                          </>
                        ) : (
                          <span className="text-xs text-gray-400">No types linked</span>
                        )}
                        <LinkIcon className="h-3.5 w-3.5 text-gray-400 flex-shrink-0" />
                      </div>
                    </TableCell>
                    <TableCell className="py-2 px-2">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border transition-colors ${
                          option.status === "Active"
                            ? "bg-green-50 text-green-700 border-green-200 hover:bg-green-100"
                            : "bg-gray-50 text-gray-700 border-gray-200 hover:bg-gray-100"
                        } ${canManageRetentionOptions ? "cursor-pointer" : "cursor-default"}`}
                        onClick={
                          canManageRetentionOptions
                            ? () => handleStatusToggle(option.id, option.status)
                            : undefined
                        }
                      >
                        {option.status}
                      </span>
                    </TableCell>
                    <TableCell className="py-2 px-2 text-center">
                      <div className="flex items-center justify-center gap-1">
                        {canManageRetentionOptions ? (
                          <>
                            <button
                              className="text-gray-400 hover:text-[#1162a8] transition-colors p-0.5"
                              onClick={() => handleEdit(option)}
                            >
                              <Edit className="h-3.5 w-3.5" />
                            </button>
                            <button
                              className="text-gray-400 hover:text-red-600 transition-colors p-0.5"
                              onClick={() => handleDelete(option.id)}
                              disabled={usageGuard.checkingId === option.id}
                            >
                              <TrashIcon className="h-3.5 w-3.5" />
                            </button>
                          </>
                        ) : null}
                        {canManageRetentionOptions ? (
                          <button className="text-gray-400 hover:text-gray-600 transition-colors p-0.5">
                            <MoreVertical className="h-3.5 w-3.5" />
                          </button>
                        ) : (
                          <span className="text-xs text-gray-400">View only</span>
                        )}
                      </div>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>
      </div>

      {/* Pagination */}
      {!loading && retentionOptions.length > 0 && (
        <div className="px-4 sm:px-6 py-4 flex flex-col sm:flex-row justify-between items-center gap-4 border-t border-gray-200">
          <div className="text-sm text-gray-600">
            {t("Showing")} {Math.min(pagination.total, 1 + (currentPage - 1) * pagination.per_page)} {t("to")}{" "}
            {Math.min(pagination.total, currentPage * pagination.per_page)} {t("of")} {pagination.total} {t("entries")}
          </div>
          <div className="flex items-center space-x-1">
            <button
              className="h-8 w-8 rounded-full flex items-center justify-center text-xs bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={() => setCurrentPage(p => Math.max(1, p - 1))}
              disabled={currentPage === 1}
            >
              «
            </button>
            {Array.from({ length: Math.min(pagination.last_page, 5) }, (_, i) => {
              let pageNum
              if (pagination.last_page <= 5) {
                pageNum = i + 1
              } else if (currentPage <= 3) {
                pageNum = i + 1
              } else if (currentPage >= pagination.last_page - 2) {
                pageNum = pagination.last_page - 4 + i
              } else {
                pageNum = currentPage - 2 + i
              }

              return (
                <button
                  key={i}
                  className={`h-8 w-8 rounded-full flex items-center justify-center text-xs ${
                    currentPage === pageNum
                      ? "bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] text-white"
                      : "bg-gray-100 text-gray-600 hover:bg-gray-200"
                  }`}
                  onClick={() => setCurrentPage(pageNum)}
                >
                  {pageNum}
                </button>
              )
            })}
            <button
              className="h-8 w-8 rounded-full flex items-center justify-center text-xs bg-gray-100 text-gray-600 hover:bg-gray-200 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
              onClick={() => setCurrentPage(p => Math.min(pagination.last_page, p + 1))}
              disabled={currentPage === pagination.last_page}
            >
              »
            </button>
          </div>
        </div>
      )}

      {/* Modals */}
      <>
        <CreateRetentionOptionModal
          isOpen={showCreateModal}
          onClose={() => {
            setShowCreateModal(false)
            setEditOption(null)
            setIsCopyingOption(false)
          }}
          option={editOption}
          isCopying={isCopyingOption}
          {...usageGuard.editGuard}
          onSuccess={() => {
            // Refresh the list after successful create/update
            fetchRetentionOptions()
            // Reset to first page to see the new/updated item
            setCurrentPage(1)
          }}
        />
        <LinkRetentionTypeModal
          isOpen={showLinkRetentionTypeModal}
          onClose={() => setShowLinkRetentionTypeModal(false)}
          onApply={(selectedOptions, selectedTypes) => {
            console.log("Linking retention options:", selectedOptions, "to types:", selectedTypes)
            // Refresh the list after successful linking
            fetchRetentionOptions()
            setShowLinkRetentionTypeModal(false)
          }}
        />
        <LinkProductsModal
          isOpen={showLinkProductsModal}
          onClose={() => {
            setShowLinkProductsModal(false)
            // Refresh the list after modal closes (in case linking was successful)
            fetchRetentionOptions()
          }}
          entityType="retention-option"
          context="lab"
        />
        <LinkRetentionModal
          isOpen={showLinkRetentionModal}
          onClose={() => {
            setShowLinkRetentionModal(false)
            fetchRetentionOptions()
          }}
          context="lab"
        />
        <DeleteConfirmationModal
          isOpen={showDeleteModal}
          onClose={() => {
            setShowDeleteModal(false)
            setDeleteOptionId(null)
          }}
          onConfirm={confirmDelete}
          itemName="retention option"
        />
        <WarningActionModal {...usageGuard.modalProps} />
      </>
    </div>
  )
}

