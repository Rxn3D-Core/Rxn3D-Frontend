/**
 * Lab Pricing Manager types (RXN-162). Contract: Rxn3D-Brain/Handoffs/RXN-162.md section E,
 * `/api/v1/library/pricing-manager/...`, newer envelope `{ success, message, data, pagination? }`.
 *
 * Money is a string with two decimals ("10.00"); blank is `null`, never 0. An explicit "0.00" is a real price.
 */

export type PmSectionId =
  | "products"
  | "addons"
  | "stages"
  | "repeat_stages"
  | "materials"
  | "abutments"
  | "implants"
  | "advanced_fields"

export type PmScopeType = "lab" | "group" | "office"

/** The scope being edited. `id` is null for Lab Default. */
export interface PmScope {
  type: PmScopeType
  id: number | null
}

/** "10.00" or null (blank = inherit). */
export type PmMoney = string | null

export type PmFieldLayer = "office" | "group" | "lab_default"

export interface PmFieldSource {
  layer: PmFieldLayer
  group_name?: string | null
}

export type PmFieldKind = "price" | "repeat" | "required"

export type PmRepeatMode = "none" | "percent" | "fixed" | "full"

export type PmDraftOp = "set" | "clear" | "join" | "leave"

/** A product's teeth pricing method (RXN-178). */
export type PmTeethStrategy = "same_per_tooth" | "first_tooth_more" | "custom_per_count"

/** Why the method radios are read-only (RXN-178), in precedence order. */
export type PmTeethMethodReadonlyReason = "not_teeth_based" | "shared_product" | "not_lab_scope"

/** A price range a pending switch to custom prices proposes; 0 = no stage / grade, `max_teeth` null = open ended. */
export interface PmTeethTier {
  stage_id: number
  grade_id: number
  min_teeth: number
  max_teeth: number | null
}

/** The server draft entry that sits on top of a field (so edits survive section/filter/scope switches). */
export interface PmDraftOverlay {
  op: PmDraftOp
  value: PmMoney
  mode?: PmRepeatMode | null
  flag?: boolean | null
}

export interface PmField {
  /** Name shown for the row in a detail table (abutment add-on, platform, size); the label is used when absent. */
  row_label?: string | null
  /** Abutment add-ons: the main categories it applies to, or "All categories". */
  category?: string | null
  /** Stage fields only: the stage code, shown next to the stage name in the product detail. */
  row_code?: string | null
  /** Stable key such as `addon_price:12:7` (design doc B3). */
  field_key: string
  label: string
  /** Detail tab id such as `grades`, `stages`, `addons` (rendered through i18n, humanized as a fallback). */
  tab: string | null
  applicable: boolean
  /** Why a field is not editable (inactive pricing mode, add-on off, ...). */
  inactive_reason: string | null
  /** Contract assumption: absent means "price". `repeat` carries `mode`; `required` carries `flag`. */
  kind?: PmFieldKind
  value: PmMoney
  mode?: PmRepeatMode | null
  flag?: boolean | null
  /** Omitted at Lab Default scope (no Source column there). */
  source?: PmFieldSource | null
  /** True when this scope has its own explicit value (Clear Override is offered). */
  own_override: boolean
  lab_default_value: PmMoney
  draft: PmDraftOverlay | null
  /** Display only: "Per stage/slip", "Per case", "Per tooth", ... Owned by Product Management. */
  charge_unit: string | null
  readonly: boolean
  /** RXN-178: a price range proposed by a pending method switch; it does not exist until publish. */
  proposed?: boolean
}

export interface PmEntityLink {
  entity: string
  id: number
}

export interface PmRecord {
  id: number
  name: string
  code: string | null
  category: string | null
  subcategory?: string | null
  /** Products only: "Single stage", "Multi-stage" or "Not specified" (prototype Stage type column). */
  stage_type?: string | null
  /** Products priced per tooth: `same_per_tooth`, `first_tooth_more` or `custom_per_count`. Set in Product Management. */
  /** Abutments and implants: the pricing method set in Product Management (shown, not edited, in the detail). */
  config?: {
    pricing_mode?: "once_per_abutment" | "per_option" | "once_per_implant" | "per_platform_option" | "per_size_option"
    charge_timing?: "per_stage" | "per_case"
    charge_scope?: string | null
  } | null
  teeth_strategy?: PmTeethStrategy | null
  /** RXN-178: the pending method of the open draft (null when none). `teeth_strategy` stays the published one. */
  teeth_strategy_draft?: PmTeethStrategy | null
  teeth_method_editable?: boolean
  teeth_method_readonly_reason?: PmTeethMethodReadonlyReason | null
  /** The ranges a pending switch to custom prices proposes, or null. */
  teeth_method_draft_tiers?: PmTeethTier[] | null
  subcategory_id?: number | null
  status?: string | null
  /**
   * The record's Product Management editor (the eye action). The built API sends an entity reference
   * `{ entity, id }` (E addendum 3); a plain path string is accepted too.
   */
  pm_link: string | PmEntityLink | null
}

export interface PmRow {
  record: PmRecord
  fields: PmField[]
}

export interface PmPagination {
  total: number
  per_page: number
  current_page: number
  last_page: number
  from: number | null
  to: number | null
}

export interface PmEnvelope<T> {
  success: boolean
  message?: string
  data: T
  pagination?: PmPagination
}

export interface PmSectionMeta {
  categories?: string[]
  subcategories?: string[]
  statuses?: string[]
}

/** Contract assumption: `meta` carries filter options because a paginated page cannot derive them. */
export interface PmSectionResponse extends PmEnvelope<PmRow[]> {
  meta?: PmSectionMeta
}

/** Columns a section can be sorted by; a leading `-` in the query means descending. */
export type PmSortKey = "name" | "code" | "category" | "stage_type" | "price"

export interface PmSectionQuery {
  scope: PmScope
  search?: string
  category?: string
  subcategory?: string
  status?: string
  /** `name`, `-name`, `category`, `price`, ... */
  sort?: string
  page?: number
  per_page?: number
}

export type PmDraftKind = "price" | "repeat" | "required" | "membership" | "method"

/** One entry sent to `PUT /draft/entries`. `scope_id` is 0 for Lab Default (design doc A2.8). */
export interface PmDraftEntryInput {
  kind: PmDraftKind
  scope_type: PmScopeType
  scope_id: number
  field_key: string
  op: PmDraftOp
  value?: PmMoney
  /** A repeat rule mode, or the teeth pricing method for kind `method`. */
  mode?: PmRepeatMode | PmTeethStrategy | null
  flag?: boolean | null
  payload?: Record<string, unknown> | null
}

/** Identifies one draft entry for removal (undo). */
export interface PmDraftEntryKey {
  scope_type: PmScopeType
  scope_id: number
  field_key: string
}

export interface PmDraftSummary {
  id: number
  version: number
  entries_count: number
  scopes: Array<{ scope_type: PmScopeType; scope_id: number; scope_name: string; entries_count: number }>
  updated_by: string | null
  updated_at: string | null
}

export interface PmSaveEntriesResult {
  version: number
  /** Keys that replaced another admin's draft edit. */
  stale: PmDraftEntryKey[]
  /** A stale `if_version` is a warning, never a block (BE-3 addendum 1). */
  warnings?: Array<{ code: string; expected_version?: number; current_version?: number }>
}

export type PmBulkAdjustType = "percent" | "amount" | "set"

export interface PmBulkAdjustRequest {
  preview: boolean
  /** The section the record ids belong to (the built API needs it, BE-3 addendum 3). */
  section: PmSectionId
  scope: PmScope
  /** `components` are price types such as `stage_price`, the part of a field key before the first colon. */
  selection: { record_ids: number[]; components: string[] }
  adjust: { type: PmBulkAdjustType; value: string; rounding: "half_up" }
}

export interface PmBulkAdjustResult {
  fields: Array<{ field_key: string; label?: string; record_name?: string; before: PmMoney; after: PmMoney }>
  skipped: Array<{ field_key: string; label?: string; reason: string }>
}

// ---------------------------------------------------------------------------
// Scopes, groups and membership (RXN-170, design doc C4-C6 and E endpoints 1-5)
// ---------------------------------------------------------------------------

export interface PmGroup {
  id: number
  name: string
  member_count: number
}

export interface PmConnection {
  office_id: number
  name: string
  type: "office"
  group_id: number | null
  group_name: string | null
  has_office_prices: boolean
}

export interface PmScopesData {
  groups: PmGroup[]
  connections: PmConnection[]
}

export interface PmScopesQuery {
  q?: string
  type?: "office"
  page?: number
}

export interface PmGroupMember {
  office_id: number
  name: string
  type: "office"
  joined_at: string | null
  office_price_count: number
}

/** A row the join would replace: the office has its own price and the group has one too. */
export interface PmJoinReplaceRow {
  field_key: string
  label: string
  record_name?: string | null
  office_value: PmMoney
  office_mode?: PmRepeatMode | null
  group_value: PmMoney
  group_mode?: PmRepeatMode | null
}

export interface PmJoinPreview {
  /** The office's own prices the group would overwrite if the user chose to (the default keeps them). */
  replace: PmJoinReplaceRow[]
  fill_count: number
  /** Office prices kept by default. */
  keep_count: number
  /** Group-marked rows that would be refreshed from the group. */
  refresh_count?: number
}

/** A group-marked row on the office that leaving would delete. */
export interface PmLeaveRow {
  field_key: string
  label: string
  record_name?: string | null
  /** The value the office currently has from the group. */
  office_value: PmMoney
  office_mode?: PmRepeatMode | null
  /** What the office falls back to after leaving (Lab Default). */
  fallback_value: PmMoney
}

export interface PmLeavePreview {
  delete: PmLeaveRow[]
  keep_count?: number
}

// ---------------------------------------------------------------------------
// Draft review (E endpoint 10). FE-2 reads it to mark pending joins and leaves.
// ---------------------------------------------------------------------------

export interface PmReviewEntry {
  entry_id: number
  kind: PmDraftKind
  scope_type: PmScopeType
  scope_id: number
  scope_name: string
  field_key: string
  /** Contract assumption: the op is needed to tell a join from a leave. */
  op: PmDraftOp
  label: string
  record_name?: string | null
  old: PmMoney
  new: PmMoney
  /** For kind `method` these carry the published and the drafted teeth pricing method. */
  old_mode?: PmRepeatMode | PmTeethStrategy | null
  new_mode?: PmRepeatMode | PmTeethStrategy | null
  old_flag?: boolean | null
  new_flag?: boolean | null
  affected_offices: number
  skipped_offices: number
  stale: boolean
  /** RXN-178 method rows: the product, offices whose old-method prices stop applying, and what publish would refuse. */
  product_id?: number
  old_method_price_offices?: number
  blocking?: PmMethodBlocker[]
}

/** A price the new teeth method still needs: `field_key` is null for "no price ranges" (`no_tiers`). */
export interface PmMethodBlocker {
  field_key: string | null
  label: string
  reason: "blank" | "zero" | "no_tiers"
}

/** One product in the 422 `teeth_method_incomplete` publish error (top-level `incomplete`). */
export interface PmMethodIncomplete {
  product_id: number
  strategy: PmTeethStrategy
  missing: string[]
  no_tiers?: boolean
}

export interface PmReview {
  entries: PmReviewEntry[]
  totals: { entries: number; affected_offices: number; skipped_offices: number }
}

// ---------------------------------------------------------------------------
// Publish, schedule, batches and price change logs (RXN-171, E endpoints 11-16)
// ---------------------------------------------------------------------------

export type PmBatchStatus = "draft" | "scheduled" | "queued" | "applying" | "applied" | "partial" | "failed" | "cancelled"

export interface PmBatch {
  id: number
  status: PmBatchStatus
  /** ISO 8601 with offset; set for a scheduled batch. */
  effective_at: string | null
  timezone?: string | null
  entries_count: number
  offices_total: number
  offices_done: number
  offices_failed: number
  last_error: string | null
  published_at?: string | null
  published_by?: string | null
}

export interface PmPublishRequest {
  mode: "now" | "schedule"
  /** For a schedule: the chosen wall time as ISO 8601 with the lab's offset. */
  effective_at?: string
  timezone?: string
  /** Sent so a double click creates one batch. */
  idempotency_key: string
}

export interface PmChangeLog {
  id: number
  published_at: string
  effective_at: string | null
  author_id?: number | null
  author_name: string
  scope_type: PmScopeType
  scope_id: number
  scope_name: string
  field_key: string
  field_label: string
  product_id?: number | null
  product_name?: string | null
  old: PmMoney
  new: PmMoney
  /** `method` rows (RXN-178) carry the strategies in `old_json` / `new_json`. */
  change_type?: string | null
  old_json?: { strategy?: PmTeethStrategy | null } & Record<string, unknown> | null
  new_json?: { strategy?: PmTeethStrategy | null } & Record<string, unknown> | null
  applied_count: number
  skipped_count: number
  status: "scheduled" | "applied" | "skipped" | "failed"
}

export interface PmChangeLogQuery {
  scope_type?: PmScopeType
  scope_id?: number
  product_id?: number
  author_id?: number
  q?: string
  from?: string
  to?: string
  page?: number
}

/** E endpoint 16. `fallback` is sent when the row no longer exists; `snapshot` is the saved log row. */
export type PmLocateResult =
  | { fallback?: false; section: PmSectionId; record_id: number; tab: string | null; page: number; scope_type: PmScopeType; scope_id: number }
  | { fallback: true; snapshot: PmChangeLog }
