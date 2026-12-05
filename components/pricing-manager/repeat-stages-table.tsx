"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { Eye, Undo2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { useSourceLabel } from "@/components/pricing-manager/field-detail"
import { DraftChip } from "@/components/pricing-manager/price-input"
import { useRemoveDraftEntries, useSaveDraftEntries } from "@/hooks/use-pricing-manager"
import { useToast } from "@/hooks/use-toast"
import { entryKeyForField } from "@/lib/pricing-manager/fields"
import { pmLinkHref } from "@/lib/pricing-manager/labels"
import { buildRepeatEdit, repeatSummary, repeatView, type RepeatChoice, type RepeatError } from "@/lib/pricing-manager/repeat"
import { SortHead } from "@/components/pricing-manager/sort-head"
import type { PmField, PmRow, PmScope, PmSortKey } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

interface RepeatStagesTableProps {
  rows: PmRow[]
  scope: PmScope
  canEdit: boolean
  isFetching: boolean
  draftVersion?: number
  sort: string
  onSort: (column: PmSortKey) => void
}

const SLOT_KEY: Record<"first" | "later", string> = {
  first: "pricingManager.repeat.first",
  later: "pricingManager.repeat.later",
}

function RepeatRuleCell({
  field,
  scope,
  canEdit,
  label,
  draftVersion,
}: {
  field: PmField
  scope: PmScope
  canEdit: boolean
  label: string
  draftVersion?: number
}) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const save = useSaveDraftEntries()
  const remove = useRemoveDraftEntries()
  const view = repeatView(scope, field)
  const shownText = view.mode === "percent" || view.mode === "fixed" ? (view.value === null ? "" : String(Number(view.value))) : ""
  const [choice, setChoice] = useState<RepeatChoice>(view.choice)
  const [text, setText] = useState(shownText)
  const [error, setError] = useState<RepeatError | null>(null)
  const idBase = `pm-repeat-${field.field_key}`

  // Follow server and draft changes.
  useEffect(() => {
    setChoice(view.choice)
    setText(shownText)
    setError(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view.choice, shownText, field.draft?.op, field.field_key])

  const errors: Record<RepeatError, string> = {
    value_required: t("pricingManager.repeat.errorRequired", "Enter a number to save this rule."),
    percent_range: t("pricingManager.repeat.errorPercent", "Enter a percentage from 0 to 100."),
    amount_invalid: t("pricingManager.repeat.errorAmount", "Enter an amount of zero or more."),
    lab_inherit: t("pricingManager.repeat.errorLab", "Lab Default has no earlier rule to inherit."),
  }

  const apply = (nextChoice: RepeatChoice, raw: string) => {
    const outcome = buildRepeatEdit(scope, field, nextChoice, raw)
    if (outcome.kind === "error") {
      // Choosing percent or fixed first only reveals the number box; the rule is saved once a valid number is typed.
      setError(outcome.reason === "value_required" && raw === "" ? null : outcome.reason)
      return
    }
    setError(null)
    if (outcome.kind === "entry") {
      save.mutate(
        { entries: [outcome.entry], ifVersion: draftVersion },
        { onError: (e) => toast({ title: t("pricingManager.draft.saveFailed", "Could not save the draft change"), description: e instanceof Error ? e.message : undefined, variant: "destructive" }) },
      )
    }
    if (outcome.kind === "remove") remove.mutate([outcome.key])
  }

  const options: Array<[RepeatChoice, string]> = [
    ...(scope.type === "lab" ? [] : ([["inherit", t("pricingManager.repeat.inherit", "Inherit")]] as Array<[RepeatChoice, string]>)),
    ["none", t("pricingManager.repeat.noCharge", "No charge")],
    ["percent", t("pricingManager.repeat.percent", "Percentage of stage price")],
    ["fixed", t("pricingManager.repeat.fixed", "Fixed amount")],
    // A rule saved earlier as "full" stays visible; choosing it is not offered (open question G7).
    ...(view.mode === "full" ? ([["full", t("pricingManager.repeat.full", "Full stage price")]] as Array<[RepeatChoice, string]>) : []),
  ]

  if (!canEdit) {
    return (
      <div className="flex flex-col gap-1" data-testid={`${idBase}-readonly`}>
        <span className="text-base text-gray-900">{view.choice === "inherit" ? t("pricingManager.repeat.inheritedSummary", "Inherited: {{rule}}", { rule: repeatSummary(t, view.mode, view.value) }) : repeatSummary(t, view.mode, view.value)}</span>
        {view.drafted ? <DraftChip /> : null}
      </div>
    )
  }

  return (
    <div className="flex flex-col gap-2" data-testid={idBase}>
      <select
        aria-label={label}
        value={choice}
        data-testid={`${idBase}-mode`}
        onChange={(e) => {
          const next = e.target.value as RepeatChoice
          setChoice(next)
          setError(null)
          if (next === "percent" || next === "fixed") apply(next, text)
          else apply(next, "")
        }}
        className={cn(
          "h-9 w-full min-w-[200px] rounded-lg border bg-white px-3 text-base text-gray-900 focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]",
          view.drafted ? "border-[#FF9900] bg-[#FFF8EC]" : "border-gray-200",
        )}
      >
        {options.map(([id, text2]) => (
          <option key={id} value={id}>
            {text2}
          </option>
        ))}
      </select>
      {choice === "percent" || choice === "fixed" ? (
        <label className="flex flex-col gap-1 text-base text-gray-800">
          {choice === "percent" ? t("pricingManager.repeat.percentLabel", "Charge % of stage price") : t("pricingManager.repeat.fixedLabel", "Fixed charge")}
          <input
            type="text"
            inputMode="decimal"
            value={text}
            placeholder={choice === "percent" ? t("pricingManager.repeat.percentPlaceholder", "Enter %") : t("pricingManager.repeat.amountPlaceholder", "Enter amount")}
            data-testid={`${idBase}-value`}
            aria-invalid={error ? true : undefined}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => text !== shownText && apply(choice, text)}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur()
            }}
            className="h-9 w-36 rounded-lg border border-gray-200 px-3 text-right text-base tabular-nums focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]"
          />
        </label>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        {view.pendingClear ? <span className="text-base text-[#B36B00]" data-testid={`${idBase}-pending-clear`}>{t("pricingManager.price.pendingClear", "Override will be cleared")}</span> : null}
        {view.drafted ? <DraftChip /> : null}
        {view.drafted ? (
          <button
            type="button"
            data-testid={`${idBase}-undo`}
            onClick={() => remove.mutate([entryKeyForField(scope, field)])}
            className="inline-flex min-h-[32px] items-center gap-1 rounded-md px-1 text-base text-[#1162A8] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
          >
            <Undo2 className="h-4 w-4" aria-hidden="true" />
            {t("pricingManager.price.undoDraft", "Undo")}
          </button>
        ) : null}
        {scope.type !== "lab" && field.own_override && !view.pendingClear ? (
          <button
            type="button"
            data-testid={`${idBase}-clear-override`}
            onClick={() => apply("inherit", "")}
            className="inline-flex min-h-[32px] items-center rounded-md px-1 text-base text-[#1162A8] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
          >
            {t("pricingManager.price.clearOverride", "Clear Override")}
          </button>
        ) : null}
      </div>
      {error ? (
        <span role="alert" className="text-base text-[#CF0202]" data-testid={`${idBase}-error`}>
          {errors[error]}
        </span>
      ) : null}
    </div>
  )
}

/**
 * Repeat Stages (stage-based invoicing only): what the 2nd and the 3rd-and-later occurrence of a stage cost.
 * The rules are stored as draft entries and published like prices. Billing does not use them yet, and the page says so.
 */
export function RepeatStagesTable({ rows, scope, canEdit, isFetching, draftVersion, sort, onSort }: RepeatStagesTableProps) {
  const { t } = useTranslation()
  const sourceLabel = useSourceLabel()
  const showSource = scope.type !== "lab"
  const slotOf = (row: PmRow, slot: "first" | "later") => row.fields.find((f) => f.field_key.endsWith(`:${slot}`)) ?? null

  return (
    <div className="flex flex-col gap-3" data-testid="pm-repeat-stages">
      <p className="rounded-lg bg-[#F4F8FC] px-4 py-3 text-base text-gray-800" data-testid="pm-repeat-note">
        {t(
          "pricingManager.repeat.note",
          "These rules are saved for later. They do not change how invoices are calculated yet.",
        )}
      </p>
      <div className="rounded-lg border border-gray-200 bg-white" aria-busy={isFetching}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-base" data-testid="pm-repeat-table">
            <thead>
              <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left text-gray-700">
                <SortHead column="name" label={t("pricingManager.repeat.stage", "Stage")} sort={sort} onSort={onSort} className="px-4" />
                <th className="px-4 py-3 font-semibold">{t(SLOT_KEY.first, "First repeat (2nd occurrence)")}</th>
                <th className="px-4 py-3 font-semibold">{t(SLOT_KEY.later, "Later repeats (3rd onward)")}</th>
                {showSource ? <th className="px-4 py-3 font-semibold">{t("pricingManager.table.source", "Source")}</th> : null}
                <th className="w-16 px-4 py-3"><span className="sr-only">{t("pricingManager.table.actions", "Actions")}</span></th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const first = slotOf(row, "first")
                const later = slotOf(row, "later")
                const labels = new Set([first, later].filter((f): f is PmField => !!f).map((f) => sourceLabel(f.source)))
                const href = pmLinkHref(row.record.pm_link, "repeat_stages", row.record.name)
                return (
                  <tr key={row.record.id} data-testid={`pm-repeat-row-${row.record.id}`} className="border-b border-[#EDEEF0] align-top hover:bg-[#EAF3FB] last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-semibold text-gray-900">{row.record.name}</div>
                      {row.record.code ? <div className="text-base text-gray-600">{row.record.code}</div> : null}
                    </td>
                    {([ ["first", first], ["later", later] ] as const).map(([slot, f]) => (
                      <td key={slot} className="px-4 py-3">
                        {f ? (
                          <RepeatRuleCell field={f} scope={scope} canEdit={canEdit} label={`${row.record.name} · ${t(SLOT_KEY[slot], slot)}`} draftVersion={draftVersion} />
                        ) : null}
                      </td>
                    ))}
                    {showSource ? (
                      <td className="px-4 py-3 text-gray-800" data-testid={`pm-repeat-source-${row.record.id}`}>
                        {labels.size === 1 ? [...labels][0] : labels.size > 1 ? t("pricingManager.source.mixed", "Mixed") : ""}
                      </td>
                    ) : null}
                    <td className="px-4 py-3">
                      {href ? (
                        <Link
                          href={href}
                          data-testid={`pm-repeat-eye-${row.record.id}`}
                          aria-label={t("pricingManager.table.openInPm", "Open {{name}} in Product Management", { name: row.record.name })}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                        >
                          <Eye className="h-5 w-5" aria-hidden="true" />
                        </Link>
                      ) : null}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
