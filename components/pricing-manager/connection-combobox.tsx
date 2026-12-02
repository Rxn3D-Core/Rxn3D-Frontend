"use client"

import { useEffect, useId, useRef, useState } from "react"
import { Loader2, Search } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useScopes } from "@/hooks/use-pricing-manager"
import type { PmConnection } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

interface ConnectionComboboxProps {
  /** Currently chosen office id, or null. */
  value: number | null
  /** Name of the chosen office when it is already known (for the input text). */
  selectedName?: string | null
  onSelect: (connection: PmConnection) => void
  /** Hide these office ids (for example the members already in a group). */
  excludeIds?: readonly number[]
  label: string
  testId?: string
  placeholder?: string
}

/**
 * Searchable office selector (Individual Connections, and "add office" in a group).
 * Partial, case-insensitive search on the server; ArrowUp/ArrowDown/Enter/Escape work from the keyboard;
 * an empty result shows a no-results message.
 */
export function ConnectionCombobox({ value, selectedName, onSelect, excludeIds = [], label, testId = "pm-connection", placeholder }: ConnectionComboboxProps) {
  const { t } = useTranslation()
  const listId = useId()
  const [open, setOpen] = useState(false)
  const [text, setText] = useState("")
  const [q, setQ] = useState("")
  const [active, setActive] = useState(0)
  const rootRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const id = setTimeout(() => setQ(text.trim()), 250)
    return () => clearTimeout(id)
  }, [text])

  const query = useScopes({ q: q || undefined, type: "office" }, open)
  // Results shown while the next search is still loading are narrowed by what is typed now, so a quick Enter never picks a stale row.
  const typed = text.trim().toLowerCase()
  const items = (query.data?.data.connections ?? []).filter(
    (c) => !excludeIds.includes(c.office_id) && (!typed || c.name.toLowerCase().includes(typed)),
  )

  useEffect(() => setActive(0), [q, open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener("mousedown", onDown)
    return () => document.removeEventListener("mousedown", onDown)
  }, [open])

  const choose = (c: PmConnection) => {
    onSelect(c)
    setOpen(false)
    setText("")
    setQ("")
  }

  const shown = open ? text : (selectedName ?? "")

  return (
    <div ref={rootRef} className="relative min-w-[260px] flex-1" data-testid={testId}>
      <label className="flex flex-col gap-1 text-base font-medium text-gray-800">
        {label}
        <span className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden="true" />
          <input
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={open && items[active] ? `${listId}-${items[active].office_id}` : undefined}
            autoComplete="off"
            value={shown}
            placeholder={placeholder ?? t("pricingManager.connection.placeholder", "Search offices by name")}
            data-testid={`${testId}-input`}
            onFocus={() => setOpen(true)}
            onChange={(e) => {
              setText(e.target.value)
              setOpen(true)
            }}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault()
                setOpen(true)
                setActive((i) => Math.min(items.length - 1, i + 1))
              } else if (e.key === "ArrowUp") {
                e.preventDefault()
                setActive((i) => Math.max(0, i - 1))
              } else if (e.key === "Enter") {
                if (open && items[active]) {
                  e.preventDefault()
                  choose(items[active])
                }
              } else if (e.key === "Escape") {
                setOpen(false)
              }
            }}
            className="h-11 w-full rounded-lg border-[1.5px] border-[#E0E0E0] bg-white pl-10 pr-3 text-base focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]"
          />
        </span>
      </label>
      {open ? (
        <ul
          id={listId}
          role="listbox"
          aria-label={label}
          data-testid={`${testId}-list`}
          className="absolute z-30 mt-1 max-h-72 w-full overflow-auto rounded-lg border-[1.5px] border-[#E0E0E0] bg-white py-1 shadow-lg"
        >
          {query.isLoading ? (
            <li className="flex items-center gap-2 px-4 py-3 text-base text-gray-600">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              {t("pricingManager.connection.loading", "Loading offices...")}
            </li>
          ) : items.length === 0 ? (
            <li data-testid={`${testId}-empty`} className="px-4 py-3 text-base text-gray-700">
              {t("pricingManager.connection.noResults", "No offices match your search.")}
            </li>
          ) : (
            items.map((c, index) => (
              <li
                key={c.office_id}
                id={`${listId}-${c.office_id}`}
                role="option"
                aria-selected={c.office_id === value}
                data-testid={`${testId}-option-${c.office_id}`}
                onMouseDown={(e) => {
                  e.preventDefault()
                  choose(c)
                }}
                onMouseEnter={() => setActive(index)}
                className={cn(
                  "flex min-h-[44px] cursor-pointer flex-col justify-center px-4 py-2 text-base",
                  index === active ? "bg-[#dfeefb]" : "bg-white",
                  c.office_id === value && "font-semibold",
                )}
              >
                <span className="text-gray-900">{c.name}</span>
                <span className="text-base text-gray-600">
                  {c.group_name
                    ? t("pricingManager.connection.inGroup", "Pricing group: {{name}}", { name: c.group_name })
                    : t("pricingManager.connection.noGroup", "No group assigned")}
                </span>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  )
}
