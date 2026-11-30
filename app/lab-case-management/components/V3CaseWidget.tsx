"use client"

import { usePlanCapabilities } from "@/hooks/use-plan-capabilities"
import type { ReactNode } from "react"
import { useEffect, useState } from "react"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { V3FilterBar, DEFAULT_VISIBLE, DEFAULT_VISIBLE_OFFICE, type ColumnKey } from "./V3FilterBar"
import { V3CaseTable, type SortDirection } from "./V3CaseTable"
import type { V2CaseRowData, V2RowActions } from "@/app/lab-case-management/v2/case-table-types"
import type { SlipListingBusinessHour } from "@/lib/slip-listing-due-date"
import {
  loadSlipListingVisibleColumns,
  saveSlipListingVisibleColumns,
  type SlipListingProfile,
} from "@/lib/slip-listing-preferences"

const PAGE_SIZE_CHOICES = [20, 50, 100]

interface Props {
  /** Scopes saved column preferences in localStorage (lab vs office listing). */
  listingProfile: SlipListingProfile
  // filter bar
  search: string
  onSearchChange: (value: string) => void
  onSearchEnter: () => void
  onAdvancedFilterClick: () => void
  advancedFilterActive?: boolean
  advancedFilterContent?: ReactNode
  locations: string[]
  onLocationChange: (value: string) => void
  statuses: string[]
  onStatusChange: (status: string) => void
  onClearQuickFilters: () => void
  // table
  rows: V2CaseRowData[]
  businessHours?: readonly SlipListingBusinessHour[] | null
  holidays?: readonly string[] | null
  loading: boolean
  selected: number[]
  selectAllChecked: boolean | "indeterminate"
  onSelectAll: () => void
  onSelectRow: (id: number) => void
  onClearSelection: () => void
  rowActions: V2RowActions
  canPrintStatement: (row: V2CaseRowData) => boolean
  canSendBack: (row: V2CaseRowData) => boolean
  canCancelCase?: boolean
  canDeleteCase?: boolean
  /** Lab admin only — undo one location step from the ⋯ menu. */
  allowUndoLocation?: boolean
  /** Lab listing — click pan chip to toggle shared pan color. */
  allowPanToggle?: boolean
  canOverridePanColor?: boolean
  currentUserId?: number | null
  /**
   * Office profile listing: counterparty column reads "Lab", driver actions and
   * rush-submit icons are withheld (rush status bolt still shows), and rush rows
   * lose the amber highlight. Defaults false.
   */
  officeProfile?: boolean
  printMenuRow: number | null
  moreMenuRow: number | null
  onPrintMenuRowChange: (id: number | null) => void
  onMoreMenuRowChange: (id: number | null) => void
  // bulk actions — statement printing and archiving stay row-level only
  onBulkPrintDriverLabel: () => void
  // Multiple paper slip print disabled from listing
  // onBulkPrintPaperSlip: () => void
  // pagination
  currentPage: number
  totalPages: number
  totalCount: number
  itemsPerPage: number
  onItemsPerPageChange: (itemsPerPage: number) => void
  onPageChange: (page: number) => void
  // whole-table sorting
  sortKey: ColumnKey | null
  sortDirection: SortDirection
  onSortChange: (key: ColumnKey) => void
  rushCasePanColor: string | null
}

export function V3CaseWidget(props: Props) {
  const { showDriverScanning } = usePlanCapabilities()
  const pages = getPaginationPages(props.currentPage, props.totalPages)
  const firstEntry = props.totalCount === 0 ? 0 : (props.currentPage - 1) * props.itemsPerPage + 1
  const lastEntry = Math.min(props.currentPage * props.itemsPerPage, props.totalCount)
  const [visibleColumns, setVisibleColumns] = useState<Set<ColumnKey>>(
    () =>
      loadSlipListingVisibleColumns(props.listingProfile) ??
      (props.listingProfile === "office" ? DEFAULT_VISIBLE_OFFICE : DEFAULT_VISIBLE),
  )
  const pageSizeOptions = PAGE_SIZE_CHOICES.includes(props.itemsPerPage)
    ? PAGE_SIZE_CHOICES
    : [...PAGE_SIZE_CHOICES, props.itemsPerPage].sort((a, b) => a - b)

  useEffect(() => {
    saveSlipListingVisibleColumns(props.listingProfile, visibleColumns)
  }, [props.listingProfile, visibleColumns])

  return (
    <section className="overflow-hidden rounded-lg border border-[#e5e7eb] bg-white shadow-sm">
      <V3FilterBar
        search={props.search}
        onSearchChange={props.onSearchChange}
        onSearchEnter={props.onSearchEnter}
        onAdvancedFilterClick={props.onAdvancedFilterClick}
        advancedFilterActive={props.advancedFilterActive}
        locations={props.locations}
        onLocationChange={props.onLocationChange}
        statuses={props.statuses}
        onStatusChange={props.onStatusChange}
        onClearQuickFilters={props.onClearQuickFilters}
        visibleColumns={visibleColumns}
        onVisibleColumnsChange={setVisibleColumns}
        officeProfile={props.officeProfile}
      />
      {props.advancedFilterContent}
      {props.selected.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-blue-200 bg-blue-50 px-4 py-3">
          <span className="mr-1 text-sm font-semibold text-blue-700">Bulk actions:</span>
          {!props.officeProfile && showDriverScanning && (
            <button
              type="button"
              className="rounded px-2 py-1 text-sm text-blue-700 hover:bg-blue-100"
              onClick={props.onBulkPrintDriverLabel}
            >
              Print Driver label
            </button>
          )}
          {/* Multiple paper slip print disabled from listing
          <button
            type="button"
            className="rounded px-2 py-1 text-sm text-blue-700 hover:bg-blue-100"
            onClick={props.onBulkPrintPaperSlip}
          >
            Print Paper slip
          </button>
          */}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-sm text-blue-700">{props.selected.length} selected</span>
            <button
              type="button"
              className="rounded px-2 py-1 text-sm font-semibold text-blue-700 hover:bg-blue-100"
              onClick={props.onClearSelection}
            >
              Clear
            </button>
          </div>
        </div>
      )}
      <V3CaseTable
        rows={props.rows}
        businessHours={props.businessHours}
        holidays={props.holidays}
        loading={props.loading}
        visibleColumns={visibleColumns}
        selected={props.selected}
        selectAllChecked={props.selectAllChecked}
        onSelectAll={props.onSelectAll}
        onSelectRow={props.onSelectRow}
        rowActions={props.rowActions}
        canPrintStatement={props.canPrintStatement}
        canSendBack={props.canSendBack}
        canCancelCase={props.canCancelCase}
        canDeleteCase={props.canDeleteCase}
        allowUndoLocation={props.allowUndoLocation}
        allowPanToggle={props.allowPanToggle}
        canOverridePanColor={props.canOverridePanColor}
        currentUserId={props.currentUserId}
        officeProfile={props.officeProfile}
        printMenuRow={props.printMenuRow}
        moreMenuRow={props.moreMenuRow}
        onPrintMenuRowChange={props.onPrintMenuRowChange}
        onMoreMenuRowChange={props.onMoreMenuRowChange}
        firstEntry={firstEntry}
        lastEntry={lastEntry}
        totalCount={props.totalCount}
        statusFilter={props.statuses}
        onStatusFilterChange={props.onStatusChange}
        sortKey={props.sortKey}
        sortDirection={props.sortDirection}
        onSortChange={props.onSortChange}
        rushCasePanColor={props.rushCasePanColor}
      />
      <div className="border-t border-[#e5e7eb] bg-[#f9fafb] px-4 py-2.5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-2">
            <span className="text-[11px] font-medium text-[#77736b]">Show</span>
            <Select
              value={props.itemsPerPage.toString()}
              onValueChange={(value) => props.onItemsPerPageChange(Number.parseInt(value))}
            >
              <SelectTrigger className="h-9 w-20 text-sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={size.toString()}>{size}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <span className="text-[11px] text-[#77736b]">entries</span>
          </div>
          <div className="flex items-center justify-between gap-3 sm:justify-end">
            <span className="whitespace-nowrap text-[11px] text-[#77736b]">
              {firstEntry}–{lastEntry} of {props.totalCount}
            </span>
            <nav aria-label="Case table pagination" className="flex items-center gap-1">
              <PageButton
                disabled={props.currentPage === 1}
                label="Previous page"
                onClick={() => props.onPageChange(Math.max(1, props.currentPage - 1))}
              >
                ‹
              </PageButton>
              {pages.map((page) => (
                <PageButton
                  active={page === props.currentPage}
                  key={page}
                  label={`Page ${page}`}
                  onClick={() => props.onPageChange(page)}
                >
                  {page}
                </PageButton>
              ))}
              <PageButton
                disabled={props.currentPage === props.totalPages}
                label="Next page"
                onClick={() => props.onPageChange(Math.min(props.totalPages, props.currentPage + 1))}
              >
                ›
              </PageButton>
            </nav>
          </div>
        </div>
      </div>
    </section>
  )
}

function PageButton({
  active,
  children,
  disabled,
  label,
  onClick,
}: {
  active?: boolean
  children: ReactNode
  disabled?: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      aria-label={label}
      aria-current={active ? "page" : undefined}
      className={`grid h-7 min-w-7 place-items-center rounded px-1.5 text-[11px] transition-colors disabled:opacity-35 ${
        active ? "bg-gray-700 text-white" : "bg-gray-100 text-gray-600 hover:bg-gray-200"
      }`}
      disabled={disabled}
      type="button"
      onClick={onClick}
    >
      {children}
    </button>
  )
}

function getPaginationPages(current: number, total: number): number[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  if (current <= 4) return [1, 2, 3, 4, 5, total]
  if (current >= total - 3) return [1, total - 4, total - 3, total - 2, total - 1, total]
  return [1, current - 1, current, current + 1, total]
}
