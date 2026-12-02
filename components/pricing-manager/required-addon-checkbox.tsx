"use client"

import { useTranslation } from "react-i18next"
import { Checkbox } from "@/components/ui/checkbox"
import { DraftChip } from "@/components/pricing-manager/price-input"
import { scopeIdForApi } from "@/lib/pricing-manager/fields"
import type { PmDraftEntryInput, PmDraftEntryKey, PmScope } from "@/types/pricing-manager"

interface RequiredAddonCheckboxProps {
  /** `required_addon:P:A` (design doc B3). */
  requiredKey: string
  scope: PmScope
  canEdit: boolean
  recordName: string
  addonLabel: string
  /** The published flag of this office. */
  published: boolean
  /** The unpublished flag in the draft, or null when there is none. */
  draftFlag: boolean | null
  onSave: (entry: PmDraftEntryInput) => void
  onUndo: (key: PmDraftEntryKey) => void
}

/**
 * "Required for this office": an already enabled product add-on can be required for one office only. It is a
 * separate field from the add-on's price and is never offered for Lab Default or a group. Auto-select and
 * non-removal on the slip are enforced by the backend, not here.
 */
export function RequiredAddonCheckbox({ requiredKey, scope, canEdit, recordName, addonLabel, published, draftFlag, onSave, onUndo }: RequiredAddonCheckboxProps) {
  const { t } = useTranslation()
  if (scope.type !== "office") return null
  const drafted = draftFlag !== null
  const checked = drafted ? !!draftFlag : published
  const key: PmDraftEntryKey = { scope_type: "office", scope_id: scopeIdForApi(scope), field_key: requiredKey }

  return (
    <div className="flex flex-wrap items-center gap-3" data-testid={`pm-required-${requiredKey}`}>
      <label className="flex min-h-[44px] items-center gap-2 text-base text-gray-800">
        <Checkbox
          checked={checked}
          disabled={!canEdit}
          onCheckedChange={(v) => {
            const next = v === true
            // Back to the published value: drop the draft entry instead of keeping a no-op.
            if (next === published && drafted) onUndo(key)
            else if (next !== checked) onSave({ kind: "required", ...key, op: "set", flag: next })
          }}
          aria-label={t("pricingManager.required.label", "Require {{addon}} for this office on {{product}}", { addon: addonLabel, product: recordName })}
          data-testid={`pm-required-check-${requiredKey}`}
          className="h-5 w-5"
        />
        {t("pricingManager.required.text", "Required for this office")}
      </label>
      {drafted ? <DraftChip /> : null}
    </div>
  )
}
