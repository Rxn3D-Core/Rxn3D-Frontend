"use client"

import { useTranslation } from "react-i18next"
import { Checkbox } from "@/components/ui/checkbox"
import { DraftChip } from "@/components/pricing-manager/price-input"
import { entryKeyForField } from "@/lib/pricing-manager/fields"
import type { PmDraftEntryInput, PmDraftEntryKey, PmField, PmScope } from "@/types/pricing-manager"

interface RequiredAddonCheckboxProps {
  field: PmField
  scope: PmScope
  canEdit: boolean
  recordName: string
  addonLabel: string
  onSave: (entry: PmDraftEntryInput) => void
  onUndo: (key: PmDraftEntryKey) => void
}

/**
 * "Required for this office": an already enabled product add-on can be required for one office only. It is a
 * separate field from the add-on's price (design doc B3 `required_addon:P:A`) and is never offered for
 * Lab Default or a group. Auto-select and non-removal on the slip are enforced by the backend, not here.
 */
export function RequiredAddonCheckbox({ field, scope, canEdit, recordName, addonLabel, onSave, onUndo }: RequiredAddonCheckboxProps) {
  const { t } = useTranslation()
  if (scope.type !== "office") return null
  const published = !!field.flag
  const drafted = field.draft?.op === "set" && field.draft.flag !== null && field.draft.flag !== undefined
  const checked = drafted ? !!field.draft?.flag : published

  return (
    <div className="flex flex-wrap items-center gap-3" data-testid={`pm-required-${field.field_key}`}>
      <label className="flex min-h-[44px] items-center gap-2 text-base text-gray-800">
        <Checkbox
          checked={checked}
          disabled={!canEdit || !field.applicable || field.readonly}
          onCheckedChange={(v) => {
            const next = v === true
            const key = entryKeyForField(scope, field)
            if (next === published && drafted) onUndo(key)
            else if (next !== published || drafted) onSave({ kind: "required", ...key, op: "set", flag: next })
          }}
          aria-label={t("pricingManager.required.label", "Require {{addon}} for this office on {{product}}", { addon: addonLabel, product: recordName })}
          data-testid={`pm-required-check-${field.field_key}`}
          className="h-5 w-5"
        />
        {t("pricingManager.required.text", "Required for this office")}
      </label>
      {drafted ? <DraftChip /> : null}
    </div>
  )
}
