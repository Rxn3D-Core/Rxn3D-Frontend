"use client"

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react"
import type { PmSortKey } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

/** `name` sorts ascending, `-name` descending, anything else is not this column. */
export function sortState(sort: string, column: PmSortKey): "ascending" | "descending" | "none" {
  if (sort === column) return "ascending"
  if (sort === `-${column}`) return "descending"
  return "none"
}

/** Next sort after a click on a column: ascending, then descending, then back to the section's own order. */
export function nextSort(prev: string, column: PmSortKey): string {
  if (prev === column) return `-${column}`
  if (prev === `-${column}`) return ""
  return column
}

interface SortHeadProps {
  column: PmSortKey
  label: string
  sort: string
  onSort: (column: PmSortKey) => void
  className?: string
}

/** A column header that sorts the whole section on the server (every page), not only the rows on screen. */
export function SortHead({ column, label, sort, onSort, className }: SortHeadProps) {
  const state = sortState(sort, column)
  const Icon = state === "ascending" ? ArrowUp : state === "descending" ? ArrowDown : ArrowUpDown
  return (
    <th aria-sort={state} className={cn("px-3 py-3 text-left font-semibold", className)}>
      <button
        type="button"
        data-testid={`pm-sort-${column}`}
        onClick={() => onSort(column)}
        className="-mx-1 inline-flex min-h-[32px] items-center gap-1.5 rounded-md px-1 text-base hover:text-[#1162a8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
      >
        {label}
        <Icon className={cn("h-4 w-4", state === "none" ? "text-gray-300" : "text-[#1162A8]")} aria-hidden="true" />
      </button>
    </th>
  )
}
