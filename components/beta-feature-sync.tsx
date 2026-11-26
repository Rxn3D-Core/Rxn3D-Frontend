"use client"

import { useCallback, useEffect, useRef } from "react"
import { useAuth } from "@/contexts/auth-context"
import { disconnectEcho, getEcho, initializeEcho } from "@/lib/echo"
import {
  BETA_FEATURES_CHANGED_EVENT,
  BETA_FEATURES_CHANNEL,
  BETA_FEATURES_LOCAL_CHANGE_EVENT,
  fetchOwnBetaFeatureKeys,
  sameKeys,
} from "@/lib/beta-features-sync"

/**
 * RXN-136: refetches the signed-in user's beta feature keys on app load, on return to
 * the tab, on the realtime `beta-features.changed` event and after a superadmin change
 * in this tab, then updates the session user so useBetaFeature re-renders at once.
 * A failed fetch keeps the current keys and never signs the user out.
 */
export function BetaFeatureSync() {
  const { user, token, updateSessionUser } = useAuth()
  const userId = user?.id
  const current = useRef<{ id?: number; keys?: string[] }>({})
  current.current = { id: userId, keys: user?.beta_features }

  const refresh = useCallback(async () => {
    const startedFor = current.current.id
    const storedToken = localStorage.getItem("token")
    if (!startedFor || !storedToken) return
    // The original fetch skips the global 401 interceptor, so a failure here can never sign the user out.
    const rawFetch = (window as Window & { __rxn3dOriginalFetch?: typeof fetch }).__rxn3dOriginalFetch ?? fetch
    const keys = await fetchOwnBetaFeatureKeys(rawFetch, process.env.NEXT_PUBLIC_API_BASE_URL ?? "", storedToken)
    if (!keys || current.current.id !== startedFor || sameKeys(current.current.keys, keys)) return
    updateSessionUser({ beta_features: keys })
  }, [updateSessionUser])

  useEffect(() => {
    if (!userId) return
    void refresh()
    const onVisible = () => {
      if (document.visibilityState === "visible") void refresh()
    }
    const onLocalChange = () => void refresh()
    document.addEventListener("visibilitychange", onVisible)
    window.addEventListener(BETA_FEATURES_LOCAL_CHANGE_EVENT, onLocalChange)
    return () => {
      document.removeEventListener("visibilitychange", onVisible)
      window.removeEventListener(BETA_FEATURES_LOCAL_CHANGE_EVENT, onLocalChange)
    }
  }, [userId, refresh])

  useEffect(() => {
    if (!userId || !token) return
    let active = true
    initializeEcho(token)
      .then((echo) => {
        if (!active) return
        echo.private(BETA_FEATURES_CHANNEL).listen(BETA_FEATURES_CHANGED_EVENT, () => void refresh())
      })
      .catch(() => {
        // Realtime unavailable: app load and return to the tab still refresh the keys.
      })
    return () => {
      active = false
      getEcho()?.leave(BETA_FEATURES_CHANNEL)
      disconnectEcho()
    }
  }, [userId, token, refresh])

  return null
}
