"use client"

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import { TableHead } from "@/components/ui/table"
import type { ChargeManagementSortBy, ChargeManagementSortDirection } from "@/lib/charge-management-preferences"

/**
 * Sortable column header shared by the Slip invoices and Product invoices lists in Charge Management
 * (moved out of the page unchanged, RXN-181).
 */
export function ChargeSortableHeader({
  label,
  sortKey,
  activeKey,
  direction,
  onSort,
  title,
}: {
  label: string
  sortKey: ChargeManagementSortBy
  activeKey: ChargeManagementSortBy
  direction: ChargeManagementSortDirection
  onSort: (key: ChargeManagementSortBy) => void
  title?: string
}) {
  const isActive = activeKey === sortKey
  return (
    <TableHead
      className="h-9 px-1.5 py-2 text-center text-[11px] font-semibold text-gray-700 whitespace-nowrap"
      title={title}
    >
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className="inline-flex w-full items-center justify-center gap-1 hover:text-[#1162a8]"
      >
        {label}
        {isActive ? (
          direction === "asc" ? (
            <ArrowUp className="h-3 w-3" />
          ) : (
            <ArrowDown className="h-3 w-3" />
          )
        ) : (
          <ArrowUpDown className="h-3 w-3 opacity-40" />
        )}
      </button>
    </TableHead>
  )
}
