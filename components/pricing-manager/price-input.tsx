"use client"

import { useEffect, useRef, useState } from "react"
import { Undo2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { canClearOverride, fieldView } from "@/lib/pricing-manager/fields"
import { formatMoney, moneyInputText } from "@/lib/pricing-manager/money"
import type { PmField, PmScope } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

export type PriceInputError = "invalid" | "negative" | "too_large" | "lab_blank"

interface PriceInputProps {
  field: PmField
  scope: PmScope
  canEdit: boolean
  /** Accessible name, usually "<record> · <field label>". */
  label: string
  /** Called with the typed text when it changed. Returns an error key to show under the box. */
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
  /** Show the Clear Override control (hidden for the Required-add-on style rows that have none). */
  showOverrideControls?: boolean
}

/**
 * One price box. Blank and 0.00 look different: blank shows a dashed box with a "Not set" note,
 * an explicit zero shows 0.00 with an "Explicit $0.00" note. A drafted value carries a Draft chip
 * and an Undo button; the draft is on the server, so it survives section, filter and scope changes.
 */
export function PriceInput({
  field,
  scope,
  canEdit,
  label,
  onCommit,
  onClearOverride,
  onUndoDraft,
  showOverrideControls = true,
}: PriceInputProps) {
  const { t } = useTranslation()
  const view = fieldView(field, canEdit)
  const shownText = moneyInputText(view.value)
  const [text, setText] = useState(shownText)
  const [error, setError] = useState<PriceInputError | null>(null)
  const focused = useRef(false)

  // Follow server/draft changes unless the user is typing.
  useEffect(() => {
    if (!focused.current) setText(shownText)
  }, [shownText])

  const commit = () => {
    focused.current = false
    if (text === shownText) {
      setError(null)
      return
    }
    const result = onCommit(field, text)
    setError(result)
    if (result) setText(shownText)
  }

  const errorText: Record<PriceInputError, string> = {
    invalid: t("pricingManager.price.errorInvalid", "Enter a price such as 12.50."),
    negative: t("pricingManager.price.errorNegative", "Enter a price of zero or more."),
    too_large: t("pricingManager.price.errorTooLarge", "That price is too large."),
    lab_blank: t("pricingManager.price.errorLabBlank", "Lab Default prices cannot be blank. Enter a price (0.00 for free)."),
  }

  const idBase = `pm-price-${field.field_key}`
  const showClear = showOverrideControls && canEdit && canClearOverride(scope, field)

  // Read-only: plain text, but blank and zero still differ.
  if (!view.editable) {
    return (
      <div className="flex flex-col gap-1" data-testid={`${idBase}-readonly`}>
        <span
          className={cn("text-base tabular-nums", view.state === "blank" ? "italic text-gray-500" : "font-medium text-gray-900")}
          data-testid={`${idBase}-value`}
          data-money-state={view.state}
        >
          {view.state === "blank" ? t("pricingManager.price.notSet", "Not set") : formatMoney(view.value)}
        </span>
        {view.state === "zero" ? (
          <span className="text-base text-[#119933]">{t("pricingManager.price.explicitZero", "Explicit $0.00")}</span>
        ) : null}
        {view.drafted ? <DraftChip /> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-2">
        <span aria-hidden="true" className="text-base text-gray-500">
          $
        </span>
        <input
          id={idBase}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          value={text}
          placeholder={t("pricingManager.price.blankPlaceholder", "Blank")}
          aria-label={t("pricingManager.price.inputLabel", "{{label}} price", { label })}
          aria-invalid={error ? true : undefined}
          data-testid={idBase}
          data-money-state={view.state}
          onFocus={() => {
            focused.current = true
          }}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.currentTarget.blur()
            } else if (e.key === "Escape") {
              setText(shownText)
              setError(null)
              focused.current = false
              e.currentTarget.blur()
            }
          }}
          className={cn(
            "h-11 w-32 rounded-lg border-[1.5px] bg-white px-3 text-right text-base tabular-nums text-gray-900 transition-colors duration-200 placeholder:italic placeholder:text-gray-400 focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]",
            view.state === "blank" ? "border-dashed border-[#BDBDBD] bg-gray-50" : "border-solid border-[#E0E0E0]",
            view.drafted && "border-[#FF9900] bg-[#FFF8EC]",
            error && "border-[#CF0202]",
          )}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {view.state === "blank" && !view.pendingClear ? (
          <span className="text-base italic text-gray-500" data-testid={`${idBase}-blank`}>
            {scope.type === "lab"
              ? t("pricingManager.price.notSet", "Not set")
              : t("pricingManager.price.notSetInherits", "Not set (inherits)")}
          </span>
        ) : null}
        {view.state === "zero" ? (
          <span className="text-base font-medium text-[#119933]" data-testid={`${idBase}-zero`}>
            {t("pricingManager.price.explicitZero", "Explicit $0.00")}
          </span>
        ) : null}
        {view.pendingClear ? (
          <span className="text-base text-[#B36B00]" data-testid={`${idBase}-pending-clear`}>
            {t("pricingManager.price.pendingClear", "Override will be cleared")}
          </span>
        ) : null}
        {view.drafted ? <DraftChip /> : null}
        {view.drafted ? (
          <button
            type="button"
            data-testid={`${idBase}-undo`}
            onClick={() => onUndoDraft(field)}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-1 text-base text-[#1162A8] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
            {t("pricingManager.price.undoDraft", "Undo")}
          </button>
        ) : null}
        {showClear ? (
          <button
            type="button"
            data-testid={`${idBase}-clear-override`}
            onClick={() => onClearOverride(field)}
            className="inline-flex min-h-[32px] items-center rounded-md px-1 text-base text-[#1162A8] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
          >
            {t("pricingManager.price.clearOverride", "Clear Override")}
          </button>
        ) : null}
      </div>
      {error ? (
        <span role="alert" className="text-base text-[#CF0202]" data-testid={`${idBase}-error`}>
          {errorText[error]}
        </span>
      ) : null}
    </div>
  )
}

export function DraftChip() {
  const { t } = useTranslation()
  return (
    <span
      data-testid="pm-draft-chip"
      className="inline-flex items-center rounded-full bg-[#FFF1D6] px-2.5 py-0.5 text-base font-medium text-[#8A5200]"
    >
      {t("pricingManager.price.draft", "Draft")}
    </span>
  )
}
