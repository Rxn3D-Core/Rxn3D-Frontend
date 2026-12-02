"use client"

import type React from "react"
import { useTranslation } from "react-i18next"
import { FieldMatrix } from "@/components/pricing-manager/field-matrix"
import { PriceInput, type PriceInputError } from "@/components/pricing-manager/price-input"
import { groupFieldsByTab } from "@/lib/pricing-manager/fields"
import { tabFallbackLabel, tabSlug } from "@/lib/pricing-manager/labels"
import type { PmField, PmFieldSource, PmRow, PmScope } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

export function useTabLabel() {
  const { t } = useTranslation()
  return (tab: string) => t(`pricingManager.tabs.${tabSlug(tab)}`, tabFallbackLabel(tab))
}

/** "Lab Default", "Group: Preferred Partners" or "Office override". Empty at Lab Default (no Source column there). */
export function useSourceLabel() {
  const { t } = useTranslation()
  return (source: PmFieldSource | null | undefined): string => {
    if (!source) return ""
    if (source.layer === "office") return t("pricingManager.source.office", "Office override")
    if (source.layer === "group") {
      return source.group_name
        ? t("pricingManager.source.groupNamed", "Group: {{name}}", { name: source.group_name })
        : t("pricingManager.source.group", "Group")
    }
    return t("pricingManager.source.labDefault", "Lab Default")
  }
}

interface FieldDetailProps {
  row: PmRow
  scope: PmScope
  canEdit: boolean
  hiddenTabs: readonly string[]
  activeTab: string | undefined
  onTabChange: (tab: string) => void
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
  /** Extra content next to a price (the required add-on checkbox in Individual Connections, FE-2). */
  renderFieldExtra?: (field: PmField, row: PmRow) => React.ReactNode
}

/** The expandable pricing detail of one record: only the tabs and fields that apply, never an empty matrix. */
export function FieldDetail({
  row,
  scope,
  canEdit,
  hiddenTabs,
  activeTab,
  onTabChange,
  onCommit,
  onClearOverride,
  onUndoDraft,
  renderFieldExtra,
}: FieldDetailProps) {
  const { t } = useTranslation()
  const tabLabel = useTabLabel()
  if (row.record.config?.charge_timing !== undefined) {
    return (
      <AbutmentDetail
        row={row}
        scope={scope}
        canEdit={canEdit}
        activeTab={activeTab}
        onTabChange={onTabChange}
        onCommit={onCommit}
        onClearOverride={onClearOverride}
        onUndoDraft={onUndoDraft}
      />
    )
  }
  if (row.record.config?.charge_timing === undefined && row.record.config?.pricing_mode) {
    return (
      <ImplantDetail
        row={row}
        scope={scope}
        canEdit={canEdit}
        activeTab={activeTab}
        onTabChange={onTabChange}
        onCommit={onCommit}
        onClearOverride={onClearOverride}
        onUndoDraft={onUndoDraft}
      />
    )
  }
  const groups = mergeTeethGroups(groupFieldsByTab(row.fields, hiddenTabs))
  const current = groups.find((g) => g.tab === activeTab) ?? groups[0]
  if (!current) return null
  const recordId = row.record.id

  return (
    <div className="flex flex-col gap-3" data-testid={`pm-detail-${recordId}`}>
      {groups.length > 1 ? (
        <div role="tablist" aria-label={t("pricingManager.detail.tabs", "Pricing detail tabs")} className="flex flex-wrap gap-1 border-b border-gray-200">
          {groups.map((group) => {
            const selected = group.tab === current.tab
            const drafts = group.fields.filter((f) => f.draft).length
            return (
              <button
                key={group.tab}
                type="button"
                role="tab"
                aria-selected={selected}
                data-testid={`pm-detail-tab-${recordId}-${tabSlug(group.tab)}`}
                onClick={() => onTabChange(group.tab)}
                className={cn(
                  "-mb-px inline-flex min-h-[40px] items-center gap-2 border-b-[3px] px-4 text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                  selected ? "border-[#1162a8] text-[#1162a8]" : "border-transparent text-gray-600 hover:text-[#1162a8]",
                )}
              >
                {tabLabel(group.tab)}
                {drafts > 0 ? <span className="h-2.5 w-2.5 rounded-full bg-[#FF9900]" aria-label={t("pricingManager.price.draft", "Draft")} /> : null}
              </button>
            )
          })}
        </div>
      ) : null}

      {current.tab === TEETH_TAB ? (
        <TeethPricingPanel
          row={row}
          scope={scope}
          canEdit={canEdit}
          fields={current.fields}
          onCommit={onCommit}
          onClearOverride={onClearOverride}
          onUndoDraft={onUndoDraft}
        />
      ) : (
      <FieldMatrix
        row={row}
        scope={scope}
        canEdit={canEdit}
        fields={current.fields}
        priceHeading={row.record.config && row.record.config.charge_timing === undefined ? t("pricingManager.detail.additionalPrice", "Additional price") : undefined}
        showTotals={tabSlug(current.tab) === "stages" && row.fields.some((f) => /^stage_/.test(f.field_key))}
        onCommit={onCommit}
        onClearOverride={onClearOverride}
        onUndoDraft={onUndoDraft}
        renderFieldExtra={renderFieldExtra}
      />
      )}
    </div>
  )
}

const TEETH_TAB = "Teeth"

/** Teeth-based pricing is one tab: the per-tooth amounts and the per-count tiers belong together. */
function mergeTeethGroups(groups: ReturnType<typeof groupFieldsByTab>): ReturnType<typeof groupFieldsByTab> {
  const teeth = groups.find((g) => g.tab === "Teeth")
  const tiers = groups.find((g) => g.tab === "Tiers")
  if (!tiers) return groups
  if (!teeth) return groups.map((g) => (g.tab === "Tiers" ? { ...g, tab: TEETH_TAB } : g))
  return groups.filter((g) => g !== tiers).map((g) => (g === teeth ? { ...g, fields: [...g.fields, ...tiers.fields] } : g))
}

const STRATEGIES = [
  ["same_per_tooth", "Same price per tooth"],
  ["first_tooth_more", "First tooth costs more"],
  ["custom_per_count", "Custom price for each count"],
] as const

/** "1 tooth", "2-3 teeth", "4+ teeth" from the tier key's last segment (`2-3`, `4-n`). */
function tierLabel(fieldKey: string): string {
  const range = fieldKey.split(":").pop() ?? ""
  const [min, max] = range.split("-")
  if (!min) return fieldKey
  if (max === "n") return `${min}+ teeth`
  if (!max || min === max) return min === "1" ? "1 tooth" : `${min} teeth`
  return `${min}-${max} teeth`
}

function chargeRuleLabel(field: PmField, recordName: string): string {
  const type = field.field_key.split(":")[0]
  if (type === "teeth_per_tooth") return "Price per tooth"
  if (type === "teeth_first") return "First tooth"
  if (type === "teeth_addl") return "Each additional tooth"
  if (type === "teeth_tier") {
    // Tiers can be for a stage or grade: keep that part of the label, then the tooth count.
    const extra = field.label.split(" · ").slice(1).filter((p) => p !== recordName && !/^\d+(-\d+)?$/.test(p) && !/^\d+\+?$/.test(p))
    return [tierLabel(field.field_key), ...extra.slice(0, 2)].join(" · ")
  }
  return field.label
}

interface TeethPricingPanelProps {
  row: PmRow
  scope: PmScope
  canEdit: boolean
  fields: PmField[]
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
}

/** Same layout as the Product Management editor: the pricing method on top (set there), then Charge rule / Price. */
function TeethPricingPanel({ row, scope, canEdit, fields, onCommit, onClearOverride, onUndoDraft }: TeethPricingPanelProps) {
  const { t } = useTranslation()
  const sourceLabel = useSourceLabel()
  const strategy = row.record.teeth_strategy ?? null
  const showSource = scope.type !== "lab"
  const recordId = row.record.id
  return (
    <section data-testid={`pm-detail-table-${recordId}`} className="overflow-hidden rounded-md border border-gray-200 bg-white">
      <div role="radiogroup" aria-label={t("pricingManager.teeth.method", "Teeth pricing method")} className="flex flex-wrap items-center gap-x-6 gap-y-2 border-b border-gray-200 px-4 py-3">
        {STRATEGIES.map(([id, label]) => (
          <label key={id} className={cn("inline-flex items-center gap-2 text-base", strategy === id ? "font-medium text-gray-900" : "text-gray-500")}>
            <input type="radio" name={`teeth-method-${recordId}`} checked={strategy === id} readOnly disabled className="h-4 w-4 accent-[#1162a8]" />
            {t(`pricingManager.teeth.${id}`, label)}
          </label>
        ))}
        <span className="text-base text-gray-500">{t("pricingManager.teeth.setInPm", "The method is set in Product Management.")}</span>
      </div>
      <table className="w-full text-base">
        <thead>
          <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left text-gray-900">
            <th className="px-4 py-3 font-semibold">{t("pricingManager.teeth.chargeRule", "Charge rule")}</th>
            <th className="px-2 py-2 font-semibold">{t("pricingManager.detail.price", "Price")}</th>
            {showSource ? <th className="px-2 py-2 font-semibold">{t("pricingManager.table.source", "Source")}</th> : null}
          </tr>
        </thead>
        <tbody>
          {fields.map((field) => (
            <tr key={field.field_key} data-testid={`pm-field-row-${field.field_key}`} className="border-b border-[#EDEEF0] last:border-0 hover:bg-[#EAF3FB]">
              <td className="px-4 py-2 text-base text-gray-900">{chargeRuleLabel(field, row.record.name)}</td>
              <td className="px-2 py-2">
                <PriceInput
                  field={field}
                  scope={scope}
                  canEdit={canEdit}
                  label={`${row.record.name} · ${field.label}`}
                  onCommit={onCommit}
                  onClearOverride={onClearOverride}
                  onUndoDraft={onUndoDraft}
                />
              </td>
              {showSource ? (
                <td className="px-2 py-2 text-gray-800" data-testid={`pm-field-source-${field.field_key}`}>
                  {sourceLabel(field.source)}
                </td>
              ) : null}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  )
}

const ABUTMENT_TABS = ["Platform pricing", "Abutment add-ons"] as const

interface AbutmentDetailProps {
  row: PmRow
  scope: PmScope
  canEdit: boolean
  activeTab: string | undefined
  onTabChange: (tab: string) => void
  onCommit: (field: PmField, raw: string) => PriceInputError | null
  onClearOverride: (field: PmField) => void
  onUndoDraft: (field: PmField) => void
}

/** Abutment panel as in the prototype: Platform pricing and Abutment add-ons, with the configuration set in the Abutment Library. */
function AbutmentDetail({ row, scope, canEdit, activeTab, onTabChange, onCommit, onClearOverride, onUndoDraft }: AbutmentDetailProps) {
  const { t } = useTranslation()
  const sourceLabel = useSourceLabel()
  const config = row.record.config
  const perOption = config?.pricing_mode === "per_option"
  const active = activeTab === ABUTMENT_TABS[1] ? ABUTMENT_TABS[1] : ABUTMENT_TABS[0]
  const showSource = scope.type !== "lab"
  const fixed = row.fields.find((f) => f.field_key.startsWith("abutment_type:")) ?? null
  const options = row.fields.filter((f) => f.field_key.startsWith("abutment_option:"))
  const addons = row.fields.filter((f) => f.field_key.startsWith("abutment_addon:"))
  const optionName = (f: PmField) => f.row_label || f.label.split(" · ").slice(1).filter((p) => p !== row.record.name).join(" · ") || f.label
  const help = t("pricingManager.config.abutmentHelp", "Pricing method and charge timing are configured in the Abutment Library.")

  const priceCell = (field: PmField) => (
    <div className="flex flex-col gap-1">
      <PriceInput
        field={field}
        scope={scope}
        canEdit={canEdit}
        label={`${row.record.name} · ${field.label}`}
        onCommit={onCommit}
        onClearOverride={onClearOverride}
        onUndoDraft={onUndoDraft}
      />
      {showSource ? (
        <span className="text-base text-gray-500" data-testid={`pm-field-source-${field.field_key}`}>
          {sourceLabel(field.source)}
        </span>
      ) : null}
    </div>
  )
  const th = "px-3 py-3 text-left font-semibold text-gray-900"
  const td = "px-3 py-3 align-middle"

  return (
    <div className="flex flex-col gap-3" data-testid={`pm-detail-${row.record.id}`}>
      <div role="tablist" aria-label={t("pricingManager.detail.tabs", "Pricing detail tabs")} className="flex flex-wrap gap-1 border-b border-gray-200">
        {ABUTMENT_TABS.map((tab) => (
          <button
            key={tab}
            type="button"
            role="tab"
            aria-selected={active === tab}
            data-testid={`pm-detail-tab-${row.record.id}-${tabSlug(tab)}`}
            onClick={() => onTabChange(tab)}
            className={cn(
              "-mb-px inline-flex min-h-[40px] items-center border-b-[3px] px-4 text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
              active === tab ? "border-[#1162a8] text-[#1162a8]" : "border-transparent text-gray-600 hover:text-[#1162a8]",
            )}
          >
            {t(`pricingManager.tabs.${tabSlug(tab)}`, tab)}
          </button>
        ))}
      </div>

      {active === ABUTMENT_TABS[0] ? (
        <div className="overflow-hidden rounded-md border border-gray-200 bg-white" data-testid={`pm-detail-table-${row.record.id}`}>
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 text-base text-gray-800">
            <span data-testid={`pm-config-${row.record.id}`}>
              {t("pricingManager.config.current", "Current configuration:")}{" "}
              {perOption ? t("pricingManager.config.per_option", "Charge per selected option") : t("pricingManager.config.once_per_abutment", "Charge once per abutment")}
            </span>
            <label className="flex items-center gap-2 font-semibold text-gray-900">
              {t("pricingManager.config.timing", "Charge timing")}
              <select
                disabled
                aria-label={t("pricingManager.config.timing", "Charge timing")}
                value={config?.charge_timing ?? "per_stage"}
                className="h-9 rounded-md border border-gray-300 bg-white px-2 text-base font-normal text-gray-900"
              >
                <option value="per_stage">{t("pricingManager.config.perStage", "Per stage/slip")}</option>
                <option value="per_case">{t("pricingManager.config.perCase", "Per case")}</option>
              </select>
              <span role="img" aria-label={help} title={help} className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#b8c4d0] text-sm font-semibold text-[#5a6b7c]">
                ?
              </span>
            </label>
          </div>
          <table className="w-full text-base">
            <thead>
              <tr className="border-b border-gray-200 bg-[#F2F2F2]">
                <th className={th}>{t("pricingManager.detail.component", "Pricing component")}</th>
                <th className={th}>{t("pricingManager.detail.price", "Price")}</th>
              </tr>
            </thead>
            <tbody>
              {fixed ? (
                <tr className="border-b border-[#EDEEF0] hover:bg-[#EAF3FB]" data-testid={`pm-field-row-${fixed.field_key}`}>
                  <td className={td}>{fixed.row_label || t("pricingManager.config.fixedCharge", "Fixed platform charge")}</td>
                  <td className={td}>{priceCell(fixed)}</td>
                </tr>
              ) : null}
              {perOption
                ? options.map((o) => (
                    <tr key={o.field_key} className="border-b border-[#EDEEF0] hover:bg-[#EAF3FB]" data-testid={`pm-field-row-${o.field_key}`}>
                      <td className={td}>{optionName(o)}</td>
                      <td className={td}>{priceCell(o)}</td>
                    </tr>
                  ))
                : null}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-md border border-gray-200 bg-white" data-testid={`pm-detail-table-${row.record.id}`}>
          {addons.length === 0 ? (
            <p className="px-4 py-6 text-base text-gray-600">{t("pricingManager.config.noAddons", "No abutment add-ons are set up for this abutment.")}</p>
          ) : (
            <table className="w-full min-w-[560px] text-base">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F2F2F2]">
                  <th className={th}>{t("pricingManager.config.addon", "Add-on")}</th>
                  <th className={th}>{t("pricingManager.matrix.category", "Main category")}</th>
                  <th className={th}>{t("pricingManager.detail.price", "Price")}</th>
                  <th className={th}>{t("pricingManager.detail.status", "Status")}</th>
                </tr>
              </thead>
              <tbody>
                {addons.map((a) => (
                  <tr key={a.field_key} className="border-b border-[#EDEEF0] hover:bg-[#EAF3FB]" data-testid={`pm-field-row-${a.field_key}`}>
                    <td className={td}>{optionName(a)}</td>
                    <td className={td}>{a.category ?? ""}</td>
                    <td className={td}>{priceCell(a)}</td>
                    <td className={`${td} text-gray-700`}>{a.applicable ? t("pricingManager.config.on", "On") : t("pricingManager.config.off", "Off")}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  )
}

const IMPLANT_TABS = [
  { tab: "Once per implant", mode: "once_per_implant", prefix: "implant_price:", heading: "Pricing component", empty: "No additional charge is configured for this implant." },
  { tab: "Per platform", mode: "per_platform_option", prefix: "implant_platform:", heading: "Platform", empty: "No platform prices are configured for this implant." },
  { tab: "Per size option", mode: "per_size_option", prefix: "implant_size:", heading: "Size option", empty: "No size prices are configured for this implant." },
] as const
const IMPLANT_SCOPES: Array<[string, string]> = [
  ["per_case", "Per case"],
  ["per_tooth", "Per tooth"],
  ["per_item", "Per item"],
  ["per_slip", "Per slip"],
  ["per_arch", "Per arch"],
]

/** Implant panel as in the prototype: one tab per pricing mode; only the mode set in the Implant Library bills. */
function ImplantDetail({ row, scope, canEdit, activeTab, onTabChange, onCommit, onClearOverride, onUndoDraft }: AbutmentDetailProps) {
  const { t } = useTranslation()
  const sourceLabel = useSourceLabel()
  const config = row.record.config
  const liveMode = config?.pricing_mode ?? "once_per_implant"
  const live = IMPLANT_TABS.find((x) => x.mode === liveMode) ?? IMPLANT_TABS[0]
  const active = IMPLANT_TABS.find((x) => x.tab === activeTab) ?? live
  const isLive = active.mode === live.mode
  const showSource = scope.type !== "lab"
  const fields = row.fields.filter((f) => f.field_key.startsWith(active.prefix))
  const modeText = t(`pricingManager.implant.${active.mode}`, active.tab)
  const help = t("pricingManager.config.implantHelp", "Pricing method and charge scope are configured in the Implant Library; inactive modes do not bill.")
  const th = "px-3 py-3 text-left font-semibold text-gray-900"
  const td = "px-3 py-3 align-middle"
  const rowName = (f: PmField) => f.row_label || f.label.split(" · ").slice(1).filter((p) => p !== row.record.name).join(" · ") || f.label

  return (
    <div className="flex flex-col gap-3" data-testid={`pm-detail-${row.record.id}`}>
      <div role="tablist" aria-label={t("pricingManager.detail.tabs", "Pricing detail tabs")} className="flex flex-wrap gap-1 border-b border-gray-200">
        {IMPLANT_TABS.map((x) => (
          <button
            key={x.tab}
            type="button"
            role="tab"
            aria-selected={active.tab === x.tab}
            data-testid={`pm-detail-tab-${row.record.id}-${tabSlug(x.tab)}`}
            onClick={() => onTabChange(x.tab)}
            className={cn(
              "-mb-px inline-flex min-h-[40px] items-center border-b-[3px] px-4 text-base font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
              active.tab === x.tab ? "border-[#1162a8] text-[#1162a8]" : "border-transparent text-gray-600 hover:text-[#1162a8]",
            )}
          >
            {t(`pricingManager.implant.${x.mode}`, x.tab)}
          </button>
        ))}
      </div>

      <div className="overflow-hidden rounded-md border border-gray-200 bg-white" data-testid={`pm-detail-table-${row.record.id}`}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200 px-4 py-3 text-base text-gray-800">
          <span data-testid={`pm-config-${row.record.id}`}>
            {isLive ? t("pricingManager.config.currentMode", "Current mode:") : t("pricingManager.config.inactiveMode", "Inactive mode:")} {modeText}
          </span>
          <label className="flex items-center gap-2 font-semibold text-gray-900">
            {t("pricingManager.config.scope", "Charge scope")}
            <select
              disabled
              aria-label={t("pricingManager.config.scope", "Charge scope")}
              value={config?.charge_scope ?? ""}
              className="h-9 rounded-md border border-gray-300 bg-white px-2 text-base font-normal text-gray-900"
            >
              {!config?.charge_scope ? <option value="">{t("pricingManager.config.notSet", "Not set")}</option> : null}
              {IMPLANT_SCOPES.map(([value, label]) => (
                <option key={value} value={value}>
                  {t(`pricingManager.config.${value}`, label)}
                </option>
              ))}
            </select>
            <span role="img" aria-label={help} title={help} className="inline-flex h-7 w-7 items-center justify-center rounded-full border border-[#b8c4d0] text-sm font-semibold text-[#5a6b7c]">
              ?
            </span>
          </label>
        </div>
        {fields.length === 0 ? (
          <p className="px-4 py-6 text-base text-gray-600">{t(`pricingManager.implant.empty.${active.mode}`, active.empty)}</p>
        ) : (
          <table className="w-full text-base">
            <thead>
              <tr className="border-b border-gray-200 bg-[#F2F2F2]">
                <th className={th}>{t(`pricingManager.implant.heading.${active.mode}`, active.heading)}</th>
                <th className={th}>{t("pricingManager.detail.additionalPrice", "Additional price")}</th>
                {showSource ? <th className={th}>{t("pricingManager.table.source", "Source")}</th> : null}
                <th className={th}>{t("pricingManager.detail.status", "Status")}</th>
              </tr>
            </thead>
            <tbody>
              {fields.map((f) => (
                <tr key={f.field_key} className="border-b border-[#EDEEF0] hover:bg-[#EAF3FB]" data-testid={`pm-field-row-${f.field_key}`}>
                  <td className={td}>{rowName(f)}</td>
                  <td className={td}>
                    <PriceInput
                      field={f}
                      scope={scope}
                      canEdit={canEdit}
                      label={`${row.record.name} · ${f.label}`}
                      onCommit={onCommit}
                      onClearOverride={onClearOverride}
                      onUndoDraft={onUndoDraft}
                    />
                  </td>
                  {showSource ? (
                    <td className={`${td} text-gray-800`} data-testid={`pm-field-source-${f.field_key}`}>
                      {sourceLabel(f.source)}
                    </td>
                  ) : null}
                  <td className={`${td} text-gray-700`}>{isLive && f.applicable ? t("pricingManager.detail.current", "Current") : t("pricingManager.config.inactiveModeStatus", "Inactive mode")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
