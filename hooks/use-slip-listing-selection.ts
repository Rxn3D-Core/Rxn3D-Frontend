import { useCallback, useEffect, useState, type SetStateAction } from "react"
import { resolveListingCustomerId } from "@/lib/customer-scope"
import type { SlipListingProfile } from "@/lib/slip-listing-page"
import { loadSlipListingSelection, saveSlipListingSelection } from "@/lib/slip-listing-selection"

/** `useState` for the ticked slip ids, saved for the current profile. */
export function useSlipListingSelection(profile: SlipListingProfile) {
  const [selected, setState] = useState<number[]>([])

  // Read after mount so the first client render matches the server's.
  useEffect(() => {
    setState(loadSlipListingSelection(profile, resolveListingCustomerId()))
  }, [profile])

  const setSelected = useCallback(
    (next: SetStateAction<number[]>) => {
      setState((current) => {
        const ids = typeof next === "function" ? next(current) : next
        saveSlipListingSelection(profile, resolveListingCustomerId(), ids)
        return ids
      })
    },
    [profile],
  )

  return [selected, setSelected] as const
}
