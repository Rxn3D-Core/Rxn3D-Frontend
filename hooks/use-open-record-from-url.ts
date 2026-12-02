"use client"

import { useEffect, useRef, useState } from "react"

interface Options<T> {
  /** The records the page has loaded. Omit for pages that can open a record by id alone. */
  items?: readonly T[]
  /** Fills the page's search box so the record is on the loaded page. */
  setSearch?: (text: string) => void
  /** Opens the editor for the record. */
  open: (item: T | { id: number }) => void
}

/**
 * RXN-162: the eye icon in the Pricing Manager links to `<page>?edit=<id>&q=<name>`. This opens that record's editor once
 * the page has loaded it, then removes the two parameters from the address. The search text makes sure the record is on
 * the loaded page; the link is dropped after a few seconds so it can never open an editor later by surprise.
 */
export function useOpenRecordFromUrl<T extends { id: number | string }>({ items, setSearch, open }: Options<T>) {
  const target = useRef<{ id: number } | null>(null)
  const [armed, setArmed] = useState(false)
  const latest = useRef({ setSearch, open })
  latest.current = { setSearch, open }

  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const id = Number(params.get("edit"))
    if (!Number.isFinite(id) || id <= 0) return
    target.current = { id }
    const q = params.get("q")
    if (q) latest.current.setSearch?.(q)
    params.delete("edit")
    params.delete("q")
    const rest = params.toString()
    window.history.replaceState(null, "", `${window.location.pathname}${rest ? `?${rest}` : ""}`)
    setArmed(true)
    const giveUp = setTimeout(() => {
      target.current = null
    }, 8000)
    return () => clearTimeout(giveUp)
  }, [])

  useEffect(() => {
    const wanted = target.current
    if (!armed || !wanted) return
    if (!items) {
      target.current = null
      latest.current.open({ id: wanted.id })
      return
    }
    const found = items.find((item) => Number(item.id) === wanted.id)
    if (found) {
      target.current = null
      latest.current.open(found)
    }
  }, [armed, items])
}
