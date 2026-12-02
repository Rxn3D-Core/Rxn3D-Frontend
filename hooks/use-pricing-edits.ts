"use client"

import { useCallback } from "react"
import { useTranslation } from "react-i18next"
import { useToast } from "@/hooks/use-toast"
import { useRemoveDraftEntries, useSaveDraftEntries } from "@/hooks/use-pricing-manager"
import { buildClearOverride, buildPriceEdit, entryKeyForField } from "@/lib/pricing-manager/fields"
import { isDraftConflict } from "@/services/pricing-manager-service"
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
    (entries: PmDraftEntryInput[]) => {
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
            toast({
              title: isDraftConflict(error)
                ? t("pricingManager.draft.conflict", "The draft was changed by someone else")
                : t("pricingManager.draft.saveFailed", "Could not save the draft change"),
              description: error instanceof Error ? error.message : undefined,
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

  return { onCommit, onClearOverride, onUndoDraft, saveEntry, undoKey, saving: save.isPending || remove.isPending }
}
