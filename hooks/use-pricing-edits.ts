"use client"

import { useCallback } from "react"
import { useTranslation } from "react-i18next"
import { useToast } from "@/hooks/use-toast"
import { useRemoveDraftEntries, useSaveDraftEntries } from "@/hooks/use-pricing-manager"
import { buildClearOverride, buildPriceEdit, entryKeyForField } from "@/lib/pricing-manager/fields"
import { draftErrorTitle } from "@/lib/pricing-manager/teeth-method"
import { isDraftConflict, PricingManagerApiError } from "@/services/pricing-manager-service"
import type { PriceInputError } from "@/components/pricing-manager/price-input"
import type { PmDraftEntryInput, PmDraftEntryKey, PmField, PmScope } from "@/types/pricing-manager"

/**
 * Wires a price box to the server draft: typing becomes a draft entry, Clear Override becomes a
 * `clear` entry, Undo removes the entry. Nothing is published here.
 */
export function usePricingEdits(scope: PmScope, canEdit: boolean, draftVersion?: number) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const save = useSaveDraftEntries()
  const remove = useRemoveDraftEntries()

  const submit = useCallback(
    (entries: PmDraftEntryInput[], onFailed?: () => void) => {
      save.mutate(
        { entries, ifVersion: draftVersion },
        {
          onSuccess: (result) => {
            if (result.stale?.length || result.warnings?.length) {
              toast({
                title: t("pricingManager.draft.staleTitle", "Some draft changes are out of date"),
                description: t(
                  "pricingManager.draft.staleBody",
                  "Another admin changed the price after you started this edit. Review it before you publish.",
                ),
              })
            }
          },
          onError: (error) => {
            onFailed?.()
            // RXN-178: method_shared_product / field_not_editable get a plain sentence instead of the server text.
            const known = draftErrorTitle(t, error instanceof PricingManagerApiError ? error.code : null)
            toast({
              title: isDraftConflict(error)
                ? t("pricingManager.draft.conflict", "The draft was changed by someone else")
                : t("pricingManager.draft.saveFailed", "Could not save the draft change"),
              description: known ?? (error instanceof Error ? error.message : undefined),
              variant: "destructive",
            })
          },
        },
      )
    },
    [draftVersion, save, t, toast],
  )

  const onCommit = useCallback(
    (field: PmField, raw: string): PriceInputError | null => {
      if (!canEdit) return null
      const outcome = buildPriceEdit(scope, field, raw)
      if (outcome.kind === "error") return outcome.reason
      if (outcome.kind === "entry") submit([outcome.entry])
      if (outcome.kind === "remove") remove.mutate([outcome.key])
      return null
    },
    [canEdit, remove, scope, submit],
  )

  const onClearOverride = useCallback(
    (field: PmField) => {
      const entry = buildClearOverride(scope, field)
      if (entry && canEdit) submit([entry])
    },
    [canEdit, scope, submit],
  )

  const onUndoDraft = useCallback(
    (field: PmField) => {
      if (canEdit) remove.mutate([entryKeyForField(scope, field)])
    },
    [canEdit, remove, scope],
  )

  const saveEntry = useCallback((entry: PmDraftEntryInput) => canEdit && submit([entry]), [canEdit, submit])
  const undoKey = useCallback((key: PmDraftEntryKey) => canEdit && remove.mutate([key]), [canEdit, remove])
  /** Several entries in one request (a method switch with its price ranges); `onFailed` runs when the save is refused. */
  const saveEntries = useCallback(
    (entries: PmDraftEntryInput[], onFailed?: () => void) => {
      if (canEdit) submit(entries, onFailed)
    },
    [canEdit, submit],
  )

  return { onCommit, onClearOverride, onUndoDraft, saveEntry, saveEntries, undoKey, saving: save.isPending || remove.isPending }
}
