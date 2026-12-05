"use client"

import { useState, useEffect, useLayoutEffect, useCallback, useMemo, useRef } from "react"
import { X, Maximize2, ChevronLeft, ChevronRight, EyeOff, AlertCircle } from "lucide-react"
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useForm, useWatch } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { ProductCreateFormSchema, type ProductCreateForm } from "@/lib/schemas"
import {
  SLIP_RELATION_FIELD_SET,
  collectImpressionsStepErrors,
  collectGumShadeStepErrors,
  collectTeethShadeStepErrors,
  collectMaterialStepErrors,
  collectAddonsStepErrors,
  collectRetentionsStepErrors,
} from "@/lib/slip-relation-step-validation"
import {
  firstProductModalValidationFailure,
  tabHasValidationErrors,
} from "@/lib/product-modal-tab-validation"
import { collectJawPhotosStepErrors } from "@/lib/product-details-step-validation"
import {
  finalizeLibraryProductApiPayload,
  validateStageAllocationPercents,
  teethStrategyApiToForm,
  hydrateTeethPricingFieldsFromDefaultGrade,
  hydrateProductLevelTeethPricingFromApi,
  mapApiVariationsToForm,
  jawPhotosStateFromProduct,
  productHasAnyJawPhotoUrls,
} from "@/lib/library-product-api-mapping"
import { normalizeSinglePreferredShadeRow } from "@/lib/product-shade-preferences"
import { useToast } from "@/hooks/use-toast"
import { useProductCategory } from "@/contexts/product-category-context"
import { useGrades } from "@/contexts/product-grades-context"
import { useStages } from "@/contexts/product-stages-context"
import { useImpressions } from "@/contexts/product-impression-context"
import { useGumShades } from "@/contexts/product-gum-shade-context"
import { useTeethShades } from "@/contexts/product-teeth-shade-context"
import { useMaterials } from "@/contexts/product-materials-context"
import { useRetention } from "@/contexts/product-retention-context"
import { useAddOns } from "@/contexts/product-add-on-context"
import { useTranslation } from "react-i18next"
import { useCustomer } from "@/contexts/customer-context"
import { useAuth } from "@/contexts/auth-context" // <-- add this import
import { getCustomerId } from "@/lib/dashboard-widgets"
import { resolveLibraryCustomerId } from "@/lib/customer-scope"
import {
  hydrateAdvanceFieldsFormFromProduct,
  serializeAdvanceFieldsForApi,
} from "@/lib/product-advance-fields-form"
import {
  hydrateRetentionOptionsFromProduct,
  serializeRetentionOptionsForApi,
  serializeRetentionsForProductApi,
  type ProductRetentionOptionLinkFormRow,
} from "@/lib/product-retention-links-form"
import { applyReleasingStageFlagsToStages } from "@/lib/product-releasing-stages"
import { useAdvanceFields, ADVANCE_FIELDS_PRODUCT_MODAL_PAGE_SIZE } from "@/lib/api/advance-mode-query"
import { useAdvanceModeAccess } from "@/hooks/use-advance-mode-access"
import { usePreferredGumShades } from "@/hooks/usePreferredGumShades"
import { usePreferredTeethShades } from "@/hooks/usePreferredTeethShades"
import { useQueryClient } from "@tanstack/react-query"
import {
  retentionOptionsCatalogQueryKey,
  useRetentionOptionsCatalogForProductModal,
  useSyncProductFormRetentionOptionsToCatalog,
} from "@/hooks/use-retention-options-catalog"
import { CreateRetentionOptionModal } from "@/components/product-management/create-retention-option-modal"
import { ExtractionsApi } from "@/lib/api-service"
import type { Extraction } from "@/lib/schemas"
import { getAuthToken, redirectToLogin } from "@/lib/auth-utils"
import { DiscardChangesDialog } from "./discard-changes-dialog"
import { LoadingOverlay } from "@/components/ui/loading-overlay"
import type { ProductSaveResult } from "@/contexts/product-products-context"
import { useInvoicingSettings } from "@/hooks/use-invoicing-settings"
import { skipsStagePriceValidation } from "@/lib/stage-pricing-visibility"

type ValidationFieldError = {
  field: string
  message: string
}

function replaceSlipFieldErrors(
  prev: ValidationFieldError[],
  field: string,
  next: ValidationFieldError[],
): ValidationFieldError[] {
  return [...prev.filter((e) => e.field !== field), ...next]
}

// Section components
import { ProductDetailsSection } from "./add-lab-product-modal/ProductDetailsSection"
import { GradesSection } from "@/components/product-management/add-lab-product-modal/GradesSection"
import { StagesSection } from "@/components/product-management/add-lab-product-modal/StagesSection"
import { ImpressionsSection } from "@/components/product-management/add-lab-product-modal/ImpressionsSection"
import { GumShadeSection } from "@/components/product-management/add-lab-product-modal/GumShadeSection"
import { TeethShadeSection } from "@/components/product-management/add-lab-product-modal/TeethShadeSection"
import { MaterialSection } from "@/components/product-management/add-lab-product-modal/MaterialSection"
import { AddOnsSection } from "@/components/product-management/add-lab-product-modal/AddOnsSection"
import { type RetentionOptionCreateRequestContext } from "@/components/product-management/add-lab-product-modal/RetentionSection"
import { AdvanceFieldsSection, type AdvanceFieldEditorRequest } from "@/components/product-management/add-lab-product-modal/AdvanceFieldsSection"
import { ToothChartConfigurationsSection } from "@/components/product-management/add-lab-product-modal/ToothChartConfigurationsSection"
import { VisibilityManagementSection } from "@/components/product-management/add-lab-product-modal/VisibilityManagementSection"
import { VariationSection } from "@/components/product-management/add-lab-product-modal/VariationSection"
import { AddFieldModal } from "@/components/advance-mode"
import type { AdvanceField } from "@/lib/api/advance-mode-query"

/** API slip visibility flags use "Yes" | "No" (product_configurations). */
function slipFlagToApi(on: boolean): "Yes" | "No" {
  return on ? "Yes" : "No"
}

/** Normalize API has_* (boolean, "Yes"/"No", "yes"/"no") to UI section boolean. */
function slipFlagFromApi(value: unknown, defaultWhenMissing = true): boolean {
  if (value === true || value === "Yes" || value === "yes") return true
  if (value === false || value === "No" || value === "no") return false
  if (value === null || value === undefined) return defaultWhenMissing
  return defaultWhenMissing
}

/** Slip section toggles from API product (same rules as sectionsFromApi in the edit load effect). */
function buildSectionsStateFromProduct(editingProduct: any) {
  const isSingleStage = editingProduct.is_single_stage === "Yes"
  const isTeethBased =
    editingProduct.is_teeth_based_price === "Yes" ||
    editingProduct.is_teeth_based_price === true ||
    editingProduct.is_teeth_based_price === "yes"
  const hasVariationRows = Array.isArray(editingProduct.variations) && editingProduct.variations.length > 0
  return {
    productDetails: true,
    variation: isTeethBased && (hasVariationRows || slipFlagFromApi(editingProduct.has_variation, true)),
    grades: slipFlagFromApi(editingProduct.has_grade, true),
    stages: isSingleStage ? false : slipFlagFromApi(editingProduct.has_stage, true),
    impressions: slipFlagFromApi(editingProduct.has_impression, true),
    gumShade: slipFlagFromApi(editingProduct.has_gum_shade, true),
    teethShade: slipFlagFromApi(editingProduct.has_teeth_shade, true),
    material: slipFlagFromApi(editingProduct.has_material, true),
    addOns: slipFlagFromApi(editingProduct.has_addon, true),
    retention: slipFlagFromApi(editingProduct.has_retention, false),
    advanceField: slipFlagFromApi((editingProduct as { has_advance_field?: unknown }).has_advance_field, true),
    extractions: slipFlagFromApi(editingProduct.has_extraction, true),
    visibilityManagement: true,
  }
}

const LAB_PRODUCT_TABS: { id: string; label: string; sectionKey: string | null }[] = [
  { id: "details", label: "Product Details", sectionKey: "productDetails" },
  { id: "pricing", label: "Pricing", sectionKey: null },
  { id: "variation", label: "Variation", sectionKey: "variation" },
  { id: "grades", label: "Grades", sectionKey: "grades" },
  { id: "stages", label: "Stages", sectionKey: "stages" },
  { id: "impressions", label: "Impressions", sectionKey: "impressions" },
  { id: "gumShade", label: "Gum Shade", sectionKey: "gumShade" },
  { id: "teethShade", label: "Teeth Shade", sectionKey: "teethShade" },
  { id: "material", label: "Material", sectionKey: "material" },
  { id: "addOns", label: "Add-Ons", sectionKey: "addOns" },
  { id: "toothChartConfigurations", label: "Tooth Chart Configurations", sectionKey: "toothChartConfigurations" },
  { id: "advanceFields", label: "Advance Field", sectionKey: "advanceField" },
  { id: "visibility", label: "Visibility", sectionKey: "visibilityManagement" },
]

interface AddLabProductModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingProduct?: any | null;
  updateProduct: (id: number, payload: any, releasingStageIds?: (string | number)[]) => Promise<ProductSaveResult>;
  createProduct: (payload: any, releasingStageIds?: (string | number)[]) => Promise<ProductSaveResult>;
  isUpdating: boolean;
  isCreating: boolean;
  /** When provided, modal can reload full detail after save and notify parent without closing */
  getProductDetail?: (id: number) => Promise<unknown>;
  onProductPersisted?: (product: Record<string, unknown>) => void;
}

export function AddLabProductModal({ 
  isOpen, 
  onClose, 
  editingProduct, 
  updateProduct, 
  createProduct, 
  isUpdating, 
  isCreating,
  getProductDetail,
  onProductPersisted,
}: AddLabProductModalProps) {
  const [clientValidationErrors, setClientValidationErrors] = useState<ValidationFieldError[]>([])
  const [serverValidationErrors, setServerValidationErrors] = useState<ValidationFieldError[]>([])
  const [manualSlipRelationErrors, setManualSlipRelationErrors] = useState<ValidationFieldError[]>([])
  const { toast } = useToast()

  const validationErrors = useMemo(
    () => [...serverValidationErrors, ...clientValidationErrors, ...manualSlipRelationErrors],
    [clientValidationErrors, serverValidationErrors, manualSlipRelationErrors],
  )
  
  // Local function to clear validation errors
  const clearValidationErrors = useCallback(() => {
    setClientValidationErrors([])
    setServerValidationErrors([])
    setManualSlipRelationErrors([])
  }, [])
  const {
    parentDropdownCategories,
    fetchParentDropdownCategories,
    categoriesWithSubcategories,
    allCategories,
    fetchAllCategories,
  } = useProductCategory()
  const { grades, fetchGrades } = useGrades()
  const { stages, fetchStages } = useStages()
  const { impressions, fetchImpressions } = useImpressions()
  const { gumShadeBrands, fetchAvailableShades, fetchGumShadeBrands } = useGumShades()
  const { teethShadeBrands, fetchTeethShadeBrands } = useTeethShades()
  const { materials, fetchMaterials } = useMaterials()
  const { retentions, fetchRetentions } = useRetention()
  const { addOns, fetchAllAddOns } = useAddOns()
  const { officeCustomers, fetchCustomers } = useCustomer()
  const { user } = useAuth() // <-- get user from auth context
  // Fetch all extraction statuses once at parent level, pass to ExtractionsSection as prop
  const [allExtractions, setAllExtractions] = useState<Extraction[]>([])
  const [isExtractionsLoading, setIsExtractionsLoading] = useState(false)
  const fetchExtractions = useCallback(async () => {
    setIsExtractionsLoading(true)
    try {
      const response = await ExtractionsApi.getExtractions({
        status: 'Active',
        per_page: 100,
        page: 1,
        sort_by: 'sequence',
        sort_order: 'asc'
      })
      setAllExtractions(response?.data?.data || [])
    } catch (err) {
      console.error("Failed to fetch extractions:", err)
      setAllExtractions([])
    } finally {
      setIsExtractionsLoading(false)
    }
  }, [])
  // Prefer user.role if present, else fallback to first role in user.roles array
  const userRole =
    typeof user?.role === "string"
      ? user.role
      : Array.isArray(user?.roles) && user.roles.length > 0
        ? user.roles[0]
        : "";
  const [isMaximized, setIsMaximized] = useState(true)
  const [showDiscardDialog, setShowDiscardDialog] = useState(false)

  type AdvanceFieldModalHostState =
    | { open: false }
    | {
        open: true
        mode: "create" | "edit"
        fieldId?: number
        catalogCustomerId: number | null
      }

  const [advanceFieldHost, setAdvanceFieldHost] = useState<AdvanceFieldModalHostState>({ open: false })
  const advanceFieldPersistRef = useRef<(field: AdvanceField) => void>(() => {})

  const handleRequestAdvanceFieldEditor = useCallback((req: AdvanceFieldEditorRequest) => {
    advanceFieldPersistRef.current = req.onPersisted
    setAdvanceFieldHost({
      open: true,
      mode: req.mode,
      fieldId: req.fieldId,
      catalogCustomerId: req.catalogCustomerId ?? null,
    })
  }, [])

  const queryClient = useQueryClient()
  const retentionOptionCatalogScopeRef = useRef<number | null>(null)
  const [retentionOptionCreateOpen, setRetentionOptionCreateOpen] = useState(false)
  const handleRequestRetentionOptionCreate = useCallback((ctx: RetentionOptionCreateRequestContext) => {
    retentionOptionCatalogScopeRef.current = ctx.catalogCustomerId
    setRetentionOptionCreateOpen(true)
  }, [])

  const retentionOptionModalScopedCustomerId = useMemo(() => {
    if (!retentionOptionCreateOpen) return undefined
    const c = retentionOptionCatalogScopeRef.current
    return typeof c === "number" && c > 0 ? c : undefined
  }, [retentionOptionCreateOpen])

  const [activeTab, setActiveTab] = useState("details")
  const [visibleTabs, setVisibleTabs] = useState<Set<string>>(new Set(["details"])) // Track which tabs are visible
  const { t } = useTranslation()

  const customerId = useMemo(() => getCustomerId(user), [user])

  const invoicingSettingsQuery = useInvoicingSettings(typeof customerId === "number" && customerId > 0 ? customerId : null)
  const labInvoicingMode = invoicingSettingsQuery.data?.invoicing_mode
  const skipStagePriceValidation = skipsStagePriceValidation(userRole, labInvoicingMode)

  /** `/library/advance/*` needs plan feature `product.advance_mode`. */
  const advanceModeAllowed = useAdvanceModeAccess()

  /** Warm advance-field catalog cache when modal opens (tab content mounts lazily). */
  useAdvanceFields(
    {
      // page: 1,
      // per_page: ADVANCE_FIELDS_PRODUCT_MODAL_PAGE_SIZE,
      status: "Active",
      ...(typeof customerId === "number" && customerId > 0 ? { customer_id: customerId } : {}),
    },
    { enabled: isOpen && advanceModeAllowed },
  )

  const retentionOptionsCatalogCustomerId = useMemo((): number | null => {
    if (typeof customerId === "number" && customerId > 0) return customerId
    return null
  }, [customerId])

  const retentionOptionsCatalog = useRetentionOptionsCatalogForProductModal(isOpen, retentionOptionsCatalogCustomerId)

  const preferredShadesFetchEnabled = isOpen && !editingProduct && Boolean(customerId)
  const {
    brand: preferredGumBrand,
    shades: preferredGumShadesList,
    loading: preferredGumLoading,
    hasExplicitPreference: gumHasExplicitPreference,
  } = usePreferredGumShades({
    customerId: customerId ?? 0,
    enabled: preferredShadesFetchEnabled,
  })
  const {
    brand: preferredTeethBrand,
    shades: preferredTeethShadesList,
    loading: preferredTeethLoading,
    hasExplicitPreference: teethHasExplicitPreference,
  } = usePreferredTeethShades({
    customerId: customerId ?? 0,
    enabled: preferredShadesFetchEnabled,
  })
  const gumPreferredAutoFill = useMemo(
    () => ({
      isOpen,
      isCreateMode: !editingProduct,
      brandId: preferredGumBrand?.id ?? null,
      shadeIds: preferredGumShadesList.map((s) => s.id),
      ready:
        preferredShadesFetchEnabled &&
        !preferredGumLoading &&
        gumHasExplicitPreference !== false &&
        preferredGumBrand?.id != null,
    }),
    [
      isOpen,
      editingProduct,
      preferredGumBrand?.id,
      preferredGumShadesList,
      preferredShadesFetchEnabled,
      preferredGumLoading,
      gumHasExplicitPreference,
    ],
  )
  const teethPreferredAutoFill = useMemo(
    () => ({
      isOpen,
      isCreateMode: !editingProduct,
      brandId: preferredTeethBrand?.id ?? null,
      shadeIds: preferredTeethShadesList.map((s) => s.id),
      ready:
        preferredShadesFetchEnabled &&
        !preferredTeethLoading &&
        teethHasExplicitPreference !== false &&
        preferredTeethBrand?.id != null,
    }),
    [
      isOpen,
      editingProduct,
      preferredTeethBrand?.id,
      preferredTeethShadesList,
      preferredShadesFetchEnabled,
      preferredTeethLoading,
      teethHasExplicitPreference,
    ],
  )

  const [sections, setSections] = useState({
    productDetails: true,
    variation: false,
    grades: true,
    stages: true,
    impressions: true,
    gumShade: true,
    teethShade: true,
    material: true,
    addOns: true,
    retention: true,
    advanceField: true,
    extractions: true,
    visibilityManagement: true,
  })

  const [expandedSections, setExpandedSections] = useState<Record<string, boolean>>({
    grades: true,
    stages: true,
    impressions: true,
    gumShade: true,
    teethShade: true,
    material: true,
    addOns: true,
    retention: true,
    advanceField: true,
    extractions: true,
    visibilityManagement: true,
  })

  // Track initial section toggles when editing (for detecting toggle-only changes)
  const [initialSections, setInitialSections] = useState<typeof sections | null>(null)
  // Simple flag: set to true whenever user toggles any section while editing
  const [sectionWasToggled, setSectionWasToggled] = useState(false)

  const tabs = LAB_PRODUCT_TABS

  // Set initial tab to "details" when editing a product
  // Show all tabs immediately when editing (product already exists)
  useEffect(() => {
    if (isOpen && editingProduct) {
      setActiveTab("details")
      const teethOn =
        editingProduct.is_teeth_based_price === "Yes" ||
        editingProduct.is_teeth_based_price === true ||
        editingProduct.is_teeth_based_price === "yes"
      const allTabIds = tabs.map((tab) => tab.id).filter((id) => id !== "variation" || teethOn)
      setVisibleTabs(new Set(allTabIds))
    } else if (isOpen && !editingProduct) {
      // For new products, only show the first tab initially
      setVisibleTabs(new Set(["details"]))
      setActiveTab("details")
    }
  }, [isOpen, editingProduct])

  // Get required fields for each step
  const getRequiredFieldsForStep = (stepId: string, isSingleStage?: string): (keyof ProductCreateForm)[] => {
    switch (stepId) {
      case "details":
        const baseFields: (keyof ProductCreateForm)[] = ["name", "code", "subcategory_id"]
        // If is_single_stage is "Yes", also require min_days_to_process and max_days_to_process
        if (isSingleStage === "Yes") {
          return [...baseFields, "min_days_to_process", "max_days_to_process"]
        }
        return baseFields
      case "pricing":
        return ["base_price"]
      default:
        return []
    }
  }

  const [releasingStageIds, setReleasingStageIds] = useState<(string | number)[]>([])
  const [initialReleasingStageIds, setInitialReleasingStageIds] = useState<(string | number)[]>([])
  const [draggedStageId, setDraggedStageId] = useState<number | null>(null)
  
  // Store custom grade names (shared between GradesSection and StagesSection)
  const [customGradeNames, setCustomGradeNames] = useState<Record<number, string>>({})
  
  // Store custom impression names
  const [customImpressionNames, setCustomImpressionNames] = useState<Record<number, string>>({})
  const [customGumShadeNames, setCustomGumShadeNames] = useState<Record<number, string>>({})
  const [customTeethShadeNames, setCustomTeethShadeNames] = useState<Record<number, string>>({})
  const [customMaterialNames, setCustomMaterialNames] = useState<Record<number, string>>({})

  const [imageBase64, setImageBase64] = useState<string | null>(null) // <-- add imageBase64 state
  const [jawPhotos, setJawPhotos] = useState<{ upper?: string | null; lower?: string | null; both?: string | null }>({})

  const handleJawPhotoChange = useCallback((jawType: "upper" | "lower" | "both", base64: string | null) => {
    setJawPhotos(prev => ({ ...prev, [jawType]: base64 }))
  }, [])
  const [initialFormValues, setInitialFormValues] = useState<ProductCreateForm | null>(null) // <-- track initial values
  const [pendingInitialCapture, setPendingInitialCapture] = useState(false) // <-- flag to capture from useWatch
  // Always holds the latest price from the API response — used as fallback when base_price is not in the payload
  const apiPriceRef = useRef<string | number | null>(null)

  // Initialize without setting image payload; only set when user selects a new file
  useEffect(() => {
    setImageBase64(null)
  }, [editingProduct?.image_url])

  const getInitialFormValues = useCallback((): ProductCreateForm => ({
    name: "",
    code: "",
    category_id: null,
    subcategory_id: null,
    type: "Both",
    status: "Active",
    sequence: 1,
    description: "",
    grades: [],
    stages: [],
    impressions: [],
    gum_shades: [],
    teeth_shades: [],
    materials: [],
    retentions: [],
    retention_options: [],
    addons: [],
    advance_fields: [],
    extractions: [],
    has_grade_based_pricing: "Yes",
    default_grade_id: undefined,
    enable_auto_billing: "Yes",
    auto_billing_days: 31,
    is_single_stage: "No",
    is_splinted: "No",
    gender_required: "No",
    age_required: "No",
    link_all_addons: "No",
    apply_retention_mechanism: "Yes",
    has_implant: "No",
    has_abutment: "No",
    retention_type: undefined,
    show_to_all_lab: "Yes",
    office_visibilities: officeCustomers.map((office) => ({
      office_id: office.id,
      is_visible: "Yes" as const,
    })),
    impression_group_id: undefined,
    gum_shade_group_id: undefined,
    teeth_shade_group_id: undefined,
    material_group_id: undefined,
    addon_group_id: undefined,
    office_grade_pricing: [],
    office_stage_pricing: [],
    office_stage_grade_pricing: [],
    base_price: "", // <-- add this field to initial values
    opposite_extractions: [],
    apply_same_status_to_opposing: true,
    request_opposing_extraction: false,
    min_days_to_process: null,
    max_days_to_process: null,
    is_teeth_based_price: "No",
    teeth_pricing_type: "same_price",
    teeth_price_per_tooth: "",
    teeth_first_tooth_price: "",
    teeth_additional_tooth_price: "",
    teeth_custom_prices: [],
    enable_tooth_count_variation: "No",
    tooth_count_variations: [],
    show_jaw_photo: "No",
    enable_default_tooth_chart: "No",
    allow_select_only_implant: "No",
    enable_custom_label: "No",
    hide_reference_teeth_selection: "No",
    custom_label: "",
    default_tooth_chart: [],
  }), [officeCustomers, stages])

  const {
    register,
    handleSubmit,
    control,
    reset,
    watch,
    getValues,
    setValue,
    trigger,
    formState: { isDirty, isValid, isSubmitting, errors, dirtyFields },
  } = useForm<ProductCreateForm>({
    resolver: zodResolver(ProductCreateFormSchema),
    defaultValues: getInitialFormValues(),
    mode: "onChange",
    reValidateMode: "onChange",
    shouldFocusError: false,
  })

  const handleRetentionOptionsCatalogSynced = useCallback((rows: ProductRetentionOptionLinkFormRow[]) => {
    setInitialFormValues((prev) => (prev ? { ...prev, retention_options: rows } : prev))
  }, [])

  useSyncProductFormRetentionOptionsToCatalog({
    enabled: isOpen,
    productKey: editingProduct?.id ?? null,
    catalog: retentionOptionsCatalog,
    control,
    setValue,
    onSynced: handleRetentionOptionsCatalogSynced,
  })

  // Watch required fields for current step
  const watchedName = watch("name")
  const watchedCode = watch("code")
  const watchedSubcategoryId = watch("subcategory_id")
  const watchedBasePrice = watch("base_price")
  const watchedIsSingleStage = useWatch({ control, name: "is_single_stage" })
  const watchedIsTeethBased = useWatch({ control, name: "is_teeth_based_price" })
  const watchedMinDays = watch("min_days_to_process")
  const watchedMaxDays = watch("max_days_to_process")
  const watchedStages = useWatch({ control, name: "stages" }) || []
  const watchedGrades = useWatch({ control, name: "grades" }) || []
  const watchedImpressions = useWatch({ control, name: "impressions" }) || []
  const watchedGumShades = useWatch({ control, name: "gum_shades" }) || []
  const watchedTeethShades = useWatch({ control, name: "teeth_shades" }) || []
  const watchedMaterialsSlip = useWatch({ control, name: "materials" }) || []
  const watchedAddonsSlip = useWatch({ control, name: "addons" }) || []
  const watchedRetentionsSlip = useWatch({ control, name: "retentions" }) || []
  const watchedRetentionOptionsSlip = useWatch({ control, name: "retention_options" }) || []
  const watchedShowJawPhoto = useWatch({ control, name: "show_jaw_photo" })
  const watchedHasGradeBasedPricing = watch("has_grade_based_pricing")

  // Clear / refresh jaw photo validation errors as slots or the toggle change
  useEffect(() => {
    setManualSlipRelationErrors((prev) => {
      const prevJaw = prev.filter((e) => e.field.startsWith("jaw_photos"))
      if (prevJaw.length === 0) return prev
      const without = prev.filter((e) => !e.field.startsWith("jaw_photos"))
      const nextJaw = collectJawPhotosStepErrors(
        { show_jaw_photo: watchedShowJawPhoto } as Record<string, unknown>,
        jawPhotos,
      )
      if (
        nextJaw.length === prevJaw.length &&
        nextJaw.every((e, i) => e.field === prevJaw[i]?.field && e.message === prevJaw[i]?.message)
      ) {
        return prev
      }
      return [...without, ...nextJaw]
    })
  }, [jawPhotos, watchedShowJawPhoto])
  const masterGradesForValidation = useMemo(
    () =>
      (Array.isArray(grades) ? grades : (grades as { data?: unknown[] })?.data || []).map(
        (g: { id?: number | string; sequence?: number }) => ({
          id: g.id as number | string,
          sequence: g.sequence,
        }),
      ),
    [grades],
  )
  const enforceLabPricing = userRole !== "superadmin"
  // Serialized key for stages to ensure useMemo recomputes when price/days change
  const stagesValidationKey = watchedStages.map((s: any) => `${s.stage_id}:${s.economy_price || s.standard_price || 0}:${s.days || 0}`).join(",")

  /** Variation tab only applies when charging per tooth; Next/Previous skip it otherwise. */
  const tabsForNavigation = useMemo(() => {
    if (watchedIsTeethBased === "Yes") return LAB_PRODUCT_TABS
    return LAB_PRODUCT_TABS.filter((t) => t.id !== "variation")
  }, [watchedIsTeethBased])

  const currentTabIndex = tabsForNavigation.findIndex((tab) => tab.id === activeTab)
  const safeTabIndex = currentTabIndex >= 0 ? currentTabIndex : 0
  const isFirstTab = safeTabIndex === 0
  const isLastTab = safeTabIndex === tabsForNavigation.length - 1

  const handlePrevious = useCallback(() => {
    if (safeTabIndex <= 0) return
    setActiveTab(tabsForNavigation[safeTabIndex - 1].id)
  }, [safeTabIndex, tabsForNavigation])

  const prevTeethBasedRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!isOpen) {
      prevTeethBasedRef.current = undefined
    }
  }, [isOpen])

  // When user turns teeth-based pricing off, hide Variation tab and clear variation fields.
  // Do not strip the tab when watch is still "No" before reset() applies — only on Yes→No transition.
  useEffect(() => {
    if (!isOpen) return
    if (watchedIsTeethBased === "Yes") {
      prevTeethBasedRef.current = watchedIsTeethBased
      setVisibleTabs((prev) => {
        if (prev.has("variation")) return prev
        const next = new Set(prev)
        next.add("variation")
        return next
      })
      return
    }
    const turningOffTeeth = prevTeethBasedRef.current === "Yes"
    prevTeethBasedRef.current = watchedIsTeethBased
    if (!turningOffTeeth) return

    setVisibleTabs((prev) => {
      if (!prev.has("variation")) return prev
      const next = new Set(prev)
      next.delete("variation")
      return next
    })
    setActiveTab((prev) => (prev === "variation" ? "details" : prev))
    setSections((s) => ({ ...s, variation: false }))
    setValue("enable_tooth_count_variation", "No", { shouldDirty: true })
    setValue("tooth_count_variations", [], { shouldDirty: true })
  }, [watchedIsTeethBased, setValue, isOpen])

  // Check if current step has errors
  const hasCurrentStepErrors = useMemo(() => {
    const requiredFields = getRequiredFieldsForStep(activeTab, watchedIsSingleStage)
    if (requiredFields.length === 0) return false

    // Check if any required field has an error
    return requiredFields.some((field) => {
      const fieldError = errors[field]
      return fieldError !== undefined
    })
  }, [activeTab, errors, watchedIsSingleStage])

  // Check if stages are selected and all have valid prices (> 0) and days (> 0)
  const areStagesPriced = useMemo(() => {
    // Only check when on stages tab
    if (activeTab !== "stages") {
      return true // Not on stages tab, so validation passes
    }

    // Product-mode labs set price only on the releasing stage ($0 on others is valid)
    if (skipStagePriceValidation) {
      return !watchedStages || watchedStages.length === 0 ? false : true
    }

    // If no stages are selected, validation fails
    if (!watchedStages || watchedStages.length === 0) {
      return false
    }

    const hasGradeBasedPricing = String(watchedHasGradeBasedPricing || "") === "Yes"
    const hasSelectedGrades = watchedGrades.length > 0

    // Check each stage
    return watchedStages.every((stage: any) => {
      // Validate days > 0 for every stage
      const days = stage.days
      const numDays = typeof days === "string" ? parseInt(days, 10) : (typeof days === "number" ? days : 0)
      if (isNaN(numDays) || numDays <= 0) return false

      if (hasGradeBasedPricing && hasSelectedGrades) {
        // For grade-based pricing, check if all grades have prices > 0
        const gradePrices = stage.grade_prices || {}
        // Check if all selected grades have prices > 0
        return watchedGrades.every((grade: any) => {
          const gradeId = grade.grade_id || grade.id
          const normalizedId = gradeId?.toString() || ""
          // Check all possible key formats (number and string)
          let price = gradePrices[gradeId] || gradePrices[normalizedId] || ""
          // Also check with numeric key if gradeId is a string
          if (!price && typeof gradeId === "string" && !isNaN(Number(gradeId))) {
            price = gradePrices[Number(gradeId)] || ""
          }
          // Fallback to the grade's own price from watchedGrades (matches StagesSection display logic)
          if (!price) {
            price = (grade as any)?.price ?? ""
          }
          const numPrice = typeof price === "string" ? parseFloat(price) : price
          return !isNaN(numPrice) && numPrice > 0
        })
      } else {
        // For non-grade-based pricing, check economy_price or standard_price
        const price = stage.economy_price || stage.standard_price || ""
        const numPrice = typeof price === "string" ? parseFloat(price) : price
        return !isNaN(numPrice) && numPrice > 0
      }
    })
  }, [activeTab, watchedStages, watchedGrades, watchedHasGradeBasedPricing, stagesValidationKey, skipStagePriceValidation])

  // Check if current step is valid (no errors and all required fields filled)
  const isCurrentStepValid = useMemo(() => {
    const requiredFields = getRequiredFieldsForStep(activeTab, watchedIsSingleStage)
    
    // For stages tab: skip stages validation when is_single_stage is "Yes" (stages auto-toggled off)
    if (activeTab === "stages") {
      if (watchedIsSingleStage === "Yes") {
        return !hasCurrentStepErrors
      }
      // First check if there are any errors
      if (hasCurrentStepErrors) return false
      
      // If there are required fields, validate them first
      if (requiredFields.length > 0) {
        const requiredFieldsValid = requiredFields.every((field) => {
          let value: any
          if (field === "name") value = watchedName
          else if (field === "code") value = watchedCode
          else if (field === "subcategory_id") value = watchedSubcategoryId
          else if (field === "base_price") value = watchedBasePrice
          else if (field === "min_days_to_process") value = watchedMinDays
          else if (field === "max_days_to_process") value = watchedMaxDays

          if (field === "subcategory_id") {
            return value !== null && value !== undefined && value !== 0
          }
          if (field === "base_price") {
            if (value === null || value === undefined || value === "") {
              return false
            }
            const numValue = typeof value === "string" ? parseFloat(value) : value
            return !isNaN(numValue) && numValue >= 0
          }
          if (field === "min_days_to_process" || field === "max_days_to_process") {
            if (value === null || value === undefined || value === "") {
              return false
            }
            const numValue = typeof value === "number" ? value : parseInt(value, 10)
            return !isNaN(numValue) && numValue >= 1
          }
          return value !== null && value !== undefined && value !== ""
        })
        // Both required fields and stages must be valid
        return requiredFieldsValid && areStagesPriced
      }
      
      // No required fields, but still need to check stages
      return areStagesPriced
    }
    
    // For grades tab: if grades section is on, require at least one grade selected
    if (activeTab === "grades" && sections.grades) {
      if (watchedGrades.length === 0) return false
    }

    if (activeTab === "impressions" && sections.impressions) {
      return (
        collectImpressionsStepErrors(
          { impressions: watchedImpressions } as Record<string, unknown>,
          { impressionsSectionEnabled: sections.impressions },
        ).length === 0
      )
    }

    if (activeTab === "gumShade" && sections.gumShade) {
      return (
        collectGumShadeStepErrors(
          { gum_shades: watchedGumShades } as Record<string, unknown>,
          { gumShadeSectionEnabled: sections.gumShade },
        ).length === 0
      )
    }

    if (activeTab === "teethShade" && sections.teethShade) {
      return (
        collectTeethShadeStepErrors(
          { teeth_shades: watchedTeethShades } as Record<string, unknown>,
          { teethShadeSectionEnabled: sections.teethShade },
        ).length === 0
      )
    }

    if (activeTab === "material" && sections.material) {
      return (
        collectMaterialStepErrors(
          { materials: watchedMaterialsSlip } as Record<string, unknown>,
          { materialSectionEnabled: sections.material },
        ).length === 0
      )
    }

    if (activeTab === "addOns" && sections.addOns) {
      return (
        collectAddonsStepErrors(
          { addons: watchedAddonsSlip } as Record<string, unknown>,
          { addOnsSectionEnabled: sections.addOns },
        ).length === 0
      )
    }

    if (activeTab === "toothChartConfigurations" && sections.retention) {
      return (
        collectRetentionsStepErrors(
          {
            retentions: watchedRetentionsSlip,
            retention_options: watchedRetentionOptionsSlip,
          } as Record<string, unknown>,
          { retentionSectionEnabled: sections.retention },
        ).length === 0
      )
    }

    // For other tabs, use standard validation
    if (requiredFields.length === 0) {
      return true
    }

    // First check if there are any errors
    if (hasCurrentStepErrors) return false

    // Then check if all required fields are filled
    return requiredFields.every((field) => {
      let value: any
      if (field === "name") value = watchedName
      else if (field === "code") value = watchedCode
      else if (field === "subcategory_id") value = watchedSubcategoryId
      else if (field === "base_price") value = watchedBasePrice
      else if (field === "min_days_to_process") value = watchedMinDays
      else if (field === "max_days_to_process") value = watchedMaxDays

      if (field === "subcategory_id") {
        return value !== null && value !== undefined && value !== 0
      }
      if (field === "base_price") {
        // Check if base_price is not empty, null, or undefined
        // Also check if it's a valid number when it's not empty
        if (value === null || value === undefined || value === "") {
          return false
        }
        const numValue = typeof value === "string" ? parseFloat(value) : value
        return !isNaN(numValue) && numValue >= 0
      }
      if (field === "min_days_to_process" || field === "max_days_to_process") {
        // Check if the value is a valid number >= 1
        if (value === null || value === undefined || value === "") {
          return false
        }
        const numValue = typeof value === "number" ? value : parseInt(value, 10)
        return !isNaN(numValue) && numValue >= 1
      }
      return value !== null && value !== undefined && value !== ""
    })
  }, [
    activeTab,
    watchedName,
    watchedCode,
    watchedSubcategoryId,
    watchedBasePrice,
    watchedIsSingleStage,
    watchedMinDays,
    watchedMaxDays,
    hasCurrentStepErrors,
    areStagesPriced,
    watchedGrades.length,
    sections.grades,
    sections.impressions,
    sections.gumShade,
    sections.teethShade,
    sections.material,
    sections.addOns,
    sections.retention,
    watchedImpressions,
    watchedGumShades,
    watchedTeethShades,
    watchedMaterialsSlip,
    watchedAddonsSlip,
    watchedRetentionsSlip,
    watchedRetentionOptionsSlip,
  ])

  const handleNext = async () => {
    if (isLastTab) return

    const requiredFields = getRequiredFieldsForStep(activeTab, watchedIsSingleStage)

    // Validate required fields for current step
    if (requiredFields.length > 0) {
      const isValid = await trigger(requiredFields as any)
      if (!isValid) {
        toast({
          title: "Validation Error",
          description: "Please fill in all required fields before proceeding.",
          variant: "destructive",
        })
        return
      }
    }

    if (activeTab === "details") {
      const record = getValues() as Record<string, unknown>
      const jawErrs = collectJawPhotosStepErrors(record, jawPhotos)
      setManualSlipRelationErrors((prev) => {
        const without = prev.filter((e) => !e.field.startsWith("jaw_photos"))
        return [...without, ...jawErrs]
      })
      if (jawErrs.length > 0) {
        toast({
          title: "Validation Error",
          description: jawErrs[0].message,
          variant: "destructive",
        })
        return
      }
    }

    // Validate grades tab: if grades section is on, require at least one grade selected
    if (activeTab === "grades" && sections.grades) {
      if (watchedGrades.length === 0) {
        toast({
          title: "Validation Error",
          description: "Please select at least one grade before proceeding.",
          variant: "destructive",
        })
        return
      }
    }

    if (activeTab === "impressions" && sections.impressions) {
      const record = getValues() as Record<string, unknown>
      const impErrsNext = collectImpressionsStepErrors(record, {
        impressionsSectionEnabled: sections.impressions,
      })
      setManualSlipRelationErrors((prev) => replaceSlipFieldErrors(prev, "impressions", impErrsNext))
      if (impErrsNext.length > 0) {
        toast({
          title: "Validation Error",
          description: impErrsNext[0].message,
          variant: "destructive",
        })
        return
      }
    }

    if (activeTab === "gumShade" && sections.gumShade) {
      const record = getValues() as Record<string, unknown>
      const err = collectGumShadeStepErrors(record, { gumShadeSectionEnabled: sections.gumShade })
      setManualSlipRelationErrors((prev) => replaceSlipFieldErrors(prev, "gum_shades", err))
      if (err.length > 0) {
        toast({ title: "Validation Error", description: err[0].message, variant: "destructive" })
        return
      }
    }

    if (activeTab === "teethShade" && sections.teethShade) {
      const record = getValues() as Record<string, unknown>
      const err = collectTeethShadeStepErrors(record, { teethShadeSectionEnabled: sections.teethShade })
      setManualSlipRelationErrors((prev) => replaceSlipFieldErrors(prev, "teeth_shades", err))
      if (err.length > 0) {
        toast({ title: "Validation Error", description: err[0].message, variant: "destructive" })
        return
      }
    }

    if (activeTab === "material" && sections.material) {
      const record = getValues() as Record<string, unknown>
      const err = collectMaterialStepErrors(record, { materialSectionEnabled: sections.material })
      setManualSlipRelationErrors((prev) => replaceSlipFieldErrors(prev, "materials", err))
      if (err.length > 0) {
        toast({ title: "Validation Error", description: err[0].message, variant: "destructive" })
        return
      }
    }

    if (activeTab === "addOns" && sections.addOns) {
      const record = getValues() as Record<string, unknown>
      const err = collectAddonsStepErrors(record, { addOnsSectionEnabled: sections.addOns })
      setManualSlipRelationErrors((prev) => replaceSlipFieldErrors(prev, "addons", err))
      if (err.length > 0) {
        toast({ title: "Validation Error", description: err[0].message, variant: "destructive" })
        return
      }
    }

    if (activeTab === "toothChartConfigurations" && sections.retention) {
      const record = getValues() as Record<string, unknown>
      const err = collectRetentionsStepErrors(record, { retentionSectionEnabled: sections.retention })
      setManualSlipRelationErrors((prev) => {
        const without = prev.filter((e) => e.field !== "retentions" && e.field !== "retention_options")
        return [...without, ...err]
      })
      if (err.length > 0) {
        toast({ title: "Validation Error", description: err[0].message, variant: "destructive" })
        return
      }
    }

    // Find the next tab to unlock (skip already-visible tabs that don't need unlocking)
    let nextIndex = safeTabIndex + 1
    if (nextIndex >= tabsForNavigation.length) return
    const nextTabId = tabsForNavigation[nextIndex].id
    // Unlock the next tab when user clicks Next
    setVisibleTabs(prev => new Set([...prev, nextTabId]))
    setActiveTab(nextTabId)
  }

  // Helper function to flatten nested errors
  const flattenErrors = (errors: any, prefix = ""): ValidationFieldError[] => {
    const errorList: ValidationFieldError[] = []
    
    for (const [key, value] of Object.entries(errors)) {
      const fieldName = prefix ? `${prefix}.${key}` : key
      
      if (value && typeof value === "object") {
        // Check if it has a message property (it's an error object)
        if ("message" in value && typeof (value as any).message === "string") {
          errorList.push({
            field: fieldName,
            message: (value as any).message || "This field is required",
          })
        } else if (Array.isArray(value)) {
          // It's an array of errors (nested array field)
          value.forEach((item: any, index: number) => {
            if (item && typeof item === "object") {
              if ("message" in item) {
                errorList.push({
                  field: `${fieldName}.${index}`,
                  message: item.message || "This field is required",
                })
              } else {
                // Recursively flatten nested errors
                errorList.push(...flattenErrors(item, `${fieldName}.${index}`))
              }
            }
          })
        } else {
          // Recursively flatten nested errors
          errorList.push(...flattenErrors(value, fieldName))
        }
      }
    }
    
    return errorList
  }

  const flattenBackendErrors = (errors: any, prefix = ""): ValidationFieldError[] => {
    if (!errors || typeof errors !== "object") {
      return []
    }

    const backendErrors: ValidationFieldError[] = []

    for (const [key, value] of Object.entries(errors)) {
      const fieldName = prefix ? `${prefix}.${key}` : key

      if (Array.isArray(value)) {
        value.forEach((item) => {
          if (typeof item === "string") {
            backendErrors.push({ field: fieldName, message: item })
          } else if (item && typeof item === "object") {
            if ("message" in item && typeof (item as any).message === "string") {
              backendErrors.push({ field: fieldName, message: (item as any).message })
            } else {
              backendErrors.push(...flattenBackendErrors(item, fieldName))
            }
          }
        })
      } else if (typeof value === "string") {
        backendErrors.push({ field: fieldName, message: value })
      } else if (value && typeof value === "object") {
        backendErrors.push(...flattenBackendErrors(value, fieldName))
      }
    }

    return backendErrors
  }

  useEffect(() => {
    if (!isValid && errors && Object.keys(errors).length > 0) {
      const errorList = flattenErrors(errors)
      setClientValidationErrors(errorList)
    } else {
      setClientValidationErrors([])
    }
  }, [isValid, errors])

  useEffect(() => {
    setManualSlipRelationErrors((prev) =>
      prev.filter((e) => {
        if (e.field === "impressions" && !sections.impressions) return false
        if (e.field === "gum_shades" && !sections.gumShade) return false
        if (e.field === "teeth_shades" && !sections.teethShade) return false
        if (e.field === "materials" && !sections.material) return false
        if (e.field === "addons" && !sections.addOns) return false
        if (e.field === "retentions" && !sections.retention) return false
        if (e.field === "retention_options" && !sections.retention) return false
        if ((e.field === "grades" || e.field.startsWith("grades.")) && !sections.grades) return false
        if ((e.field === "stages" || e.field.startsWith("stages.")) && !sections.stages) return false
        if (
          (e.field === "tooth_count_variations" || e.field.startsWith("tooth_count_variations.")) &&
          !sections.variation
        ) {
          return false
        }
        return true
      }),
    )
  }, [
    sections.impressions,
    sections.gumShade,
    sections.teethShade,
    sections.material,
    sections.addOns,
    sections.retention,
    sections.grades,
    sections.stages,
    sections.variation,
  ])

  useEffect(() => {
    setManualSlipRelationErrors((prev) => {
      const slipPrev = prev.filter((e) => SLIP_RELATION_FIELD_SET.has(e.field))
      if (slipPrev.length === 0) return prev
      const fieldsToRefresh = new Set(slipPrev.map((e) => e.field))
      const nonSlip = prev.filter((e) => !SLIP_RELATION_FIELD_SET.has(e.field))
      const v = getValues() as Record<string, unknown>
      const nextSlip: ValidationFieldError[] = []
      if (fieldsToRefresh.has("impressions")) {
        nextSlip.push(
          ...collectImpressionsStepErrors(v, { impressionsSectionEnabled: sections.impressions }),
        )
      }
      if (fieldsToRefresh.has("gum_shades")) {
        nextSlip.push(...collectGumShadeStepErrors(v, { gumShadeSectionEnabled: sections.gumShade }))
      }
      if (fieldsToRefresh.has("teeth_shades")) {
        nextSlip.push(
          ...collectTeethShadeStepErrors(v, { teethShadeSectionEnabled: sections.teethShade }),
        )
      }
      if (fieldsToRefresh.has("materials")) {
        nextSlip.push(...collectMaterialStepErrors(v, { materialSectionEnabled: sections.material }))
      }
      if (fieldsToRefresh.has("addons")) {
        nextSlip.push(...collectAddonsStepErrors(v, { addOnsSectionEnabled: sections.addOns }))
      }
      if (fieldsToRefresh.has("retentions") || fieldsToRefresh.has("retention_options")) {
        nextSlip.push(
          ...collectRetentionsStepErrors(v, { retentionSectionEnabled: sections.retention }),
        )
      }
      if (
        slipPrev.length === nextSlip.length &&
        slipPrev.every(
          (e, i) => e.field === nextSlip[i]?.field && e.message === nextSlip[i]?.message,
        )
      ) {
        return prev
      }
      return [...nonSlip, ...nextSlip]
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    watchedImpressions,
    watchedGumShades,
    watchedTeethShades,
    watchedMaterialsSlip,
    watchedAddonsSlip,
    watchedRetentionsSlip,
    watchedRetentionOptionsSlip,
    sections.impressions,
    sections.gumShade,
    sections.teethShade,
    sections.material,
    sections.addOns,
    sections.retention,
  ])

  // Validation errors are now managed locally

  const currentParentDropdownCategories = Array.isArray(parentDropdownCategories)
    ? parentDropdownCategories
    : []

  const fetchData = useCallback(() => {
    fetchParentDropdownCategories()
    fetchGrades(undefined, undefined, { ignoreListFilters: true })
    fetchStages(undefined, undefined, { ignoreListFilters: true })
    fetchImpressions(undefined, undefined, { ignoreListFilters: true })
    fetchGumShadeBrands()
    fetchTeethShadeBrands(undefined, undefined, { ignoreListFilters: true })
    fetchMaterials(undefined, undefined, { ignoreListFilters: true })
    fetchRetentions()
    fetchAllAddOns()
    fetchCustomers("office")
    fetchExtractions()
  }, [fetchParentDropdownCategories, fetchGrades, fetchStages, fetchImpressions, fetchGumShadeBrands, fetchTeethShadeBrands, fetchMaterials, fetchRetentions, fetchAllAddOns, fetchCustomers, fetchExtractions])


  useEffect(() => {
    if (isOpen) {
      fetchData()
    }
  }, [isOpen, fetchData])

  // Helper function to normalize values for comparison
  const normalizeValue = (value: any, key: string): any => {
    // Handle null/undefined/empty string as equivalent
    if (value === null || value === undefined || value === "") {
      return null;
    }

    // Normalize numeric fields (convert string numbers to numbers for comparison)
    const numericFields = ['base_price', 'min_days_to_process', 'max_days_to_process', 'sequence', 'auto_billing_days'];
    if (numericFields.includes(key)) {
      const numValue = typeof value === 'string' ? parseFloat(value) : value;
      return isNaN(numValue) ? null : numValue;
    }

    // For boolean-like fields, normalize to boolean
    if (key === 'apply_same_status_to_opposing') {
      return Boolean(value);
    }

    return value;
  };

  // Helper function to calculate diff between original and current values
  const calculateChanges = useCallback((original: any, current: any): any => {
    if (!original) return current; // If no original, return everything

    const changes: any = {};

    // Compare each field
    for (const key in current) {
      if (key === 'id' || key === 'category_id') continue; // Skip ID field and category_id (UI-only)

      const currentValue = current[key];
      const originalValue = original[key];

      // Normalize values for comparison
      const normalizedCurrent = normalizeValue(currentValue, key);
      const normalizedOriginal = normalizeValue(originalValue, key);

      // Handle arrays (like grades, stages, etc.)
      if (Array.isArray(currentValue) && Array.isArray(originalValue)) {
        // Compare array length and content
        if (JSON.stringify(currentValue) !== JSON.stringify(originalValue)) {
          changes[key] = currentValue;
        }
      }
      // Handle primitives - compare normalized values
      else if (normalizedCurrent !== normalizedOriginal) {
        changes[key] = currentValue;
      }
    }

    return changes;
  }, []);

  useEffect(() => {
    if (isOpen && editingProduct) {
      // Product GET often returns prices on `materials` while `material_details` is pivot-lightweight.
      const materialPriceByMid = new Map<number, string | number>()
      for (const m of editingProduct.materials || []) {
        const mid = m?.material_id ?? m?.id
        if (mid == null) continue
        const p = m?.price ?? m?.pivot?.price ?? m?.lab_material?.price
        if (p !== undefined && p !== null && p !== "") {
          materialPriceByMid.set(Number(mid), p)
        }
      }

      const retentionPriceByRid = new Map<number, string | number>()
      for (const r of editingProduct.retentions || []) {
        const rid = r?.retention_id ?? r?.id
        if (rid == null) continue
        const p =
          r?.price ??
          r?.pivot?.price ??
          (r as { lab_retention?: { price?: unknown } }).lab_retention?.price
        if (p !== undefined && p !== null && p !== "") {
          retentionPriceByRid.set(Number(rid), p)
        }
      }

      function mapWithStatus(arr: any[], idKey: string) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => {
          if (idKey === "gum_shade_id" || idKey === "teeth_shade_id") {
            return {
              [idKey]: item[idKey] ?? item.id,
              sequence: item.sequence && item.sequence >= 1 ? item.sequence : idx + 1,
              status: item.status || "Active",
              is_preferred:
                item.is_preferred === "Yes" ||
                item.is_preferred === true ||
                item.pivot?.is_preferred === "Yes"
                  ? "Yes"
                  : "No",
            }
          }
          const entityId = item[idKey] ?? item.id
          let rawPrice: unknown =
            item.price ??
            item.pivot?.price ??
            (item as { lab_material?: { price?: unknown } }).lab_material?.price ??
            (item as { lab_retention?: { price?: unknown } }).lab_retention?.price
          if (
            (rawPrice === undefined || rawPrice === null || rawPrice === "") &&
            idKey === "material_id" &&
            entityId != null
          ) {
            rawPrice = materialPriceByMid.get(Number(entityId))
          }
          if (
            (rawPrice === undefined || rawPrice === null || rawPrice === "") &&
            idKey === "retention_id" &&
            entityId != null
          ) {
            rawPrice = retentionPriceByRid.get(Number(entityId))
          }
          // Handle price: convert to number, default to 0 if missing/invalid
          let price = 0
          if (rawPrice !== undefined && rawPrice !== null && rawPrice !== "") {
            const parsedPrice = typeof rawPrice === "number" ? rawPrice : parseFloat(String(rawPrice))
            if (!Number.isNaN(parsedPrice) && parsedPrice >= 0) {
              price = Math.min(parsedPrice, 999999.99)
            }
          }

          const base = {
            [idKey]: item[idKey] ?? item.id,
            sequence: item.sequence && item.sequence >= 1 ? item.sequence : idx + 1, // <-- always at least 1
            status: item.status || (item.is_default === "Yes" ? "Active" : "Inactive"),
            is_default: item.is_default === "Yes" ? "Yes" : "No",
            price: price,
          }
          if (idKey === "grade_id") {
            return {
              ...base,
              markup_percent:
                item.markup_percent != null && item.markup_percent !== ""
                  ? String(item.markup_percent)
                  : undefined,
              first_tooth_price:
                item.first_tooth_price != null && item.first_tooth_price !== ""
                  ? String(item.first_tooth_price)
                  : undefined,
              additional_tooth_price:
                item.additional_tooth_price != null && item.additional_tooth_price !== ""
                  ? String(item.additional_tooth_price)
                  : undefined,
              teeth_price_tiers: Array.isArray(item.teeth_price_tiers) ? item.teeth_price_tiers : undefined,
            }
          }
          return base
        })
      }

      // Special mapping function for stages with price and days fields
      function mapStages(arr: any[]) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => {
          // Handle price: convert to string, default to empty string if missing/invalid
          let priceStr = ""
          if (item.price !== undefined && item.price !== null && item.price !== "") {
            const parsedPrice = typeof item.price === "number" ? item.price : parseFloat(item.price)
            if (!Number.isNaN(parsedPrice) && parsedPrice >= 0) {
              priceStr = parsedPrice.toString()
            }
          }

          // Handle days: use days_to_process if available, else days, default to empty string
          let daysStr = ""
          if (item.days_to_process !== undefined && item.days_to_process !== null && item.days_to_process !== "") {
            const parsedDays = typeof item.days_to_process === "number" ? item.days_to_process : parseInt(item.days_to_process, 10)
            if (!Number.isNaN(parsedDays) && parsedDays >= 0) {
              daysStr = parsedDays.toString()
            }
          } else if (item.days !== undefined && item.days !== null && item.days !== "") {
            const parsedDays = typeof item.days === "number" ? item.days : parseInt(item.days, 10)
            if (!Number.isNaN(parsedDays) && parsedDays >= 0) {
              daysStr = parsedDays.toString()
            }
          }

          return {
            stage_id: item.stage_id ?? item.id,
            sequence: idx + 1, // Always assign continuous sequence (1, 2, 3...)
            status: item.status || (item.is_default === "Yes" ? "Active" : "Inactive"),
            is_default: item.is_default === "Yes" ? "Yes" : "No",
            economy_price: priceStr,
            standard_price: priceStr,
            days: daysStr,
            grade_prices: item.grade_prices || {},
            allocation_percent:
              item.allocation_percent != null && item.allocation_percent !== ""
                ? String(item.allocation_percent)
                : undefined,
          }
        })
      }

      // Special mapping function for extractions with additional fields
      function mapExtractions(arr: any[]) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => ({
          extraction_id: item.extraction_id ?? item.id,
          sequence: item.sequence && item.sequence >= 1 ? item.sequence : idx + 1,
          status: (item.status === "Inactive" ? "Inactive" : "Active") as "Active" | "Inactive",
          is_default: (item.is_default === "Yes" ? "Yes" : "No") as "Yes" | "No",
          is_required: (item.is_required === "Yes" ? "Yes" : "No") as "Yes" | "No",
          is_optional: (item.is_optional === "Yes" ? "Yes" : "No") as "Yes" | "No",
          min_teeth: item.min_teeth ? Number(item.min_teeth) : undefined,
          max_teeth: item.max_teeth ? Number(item.max_teeth) : undefined,
        }))
      }

      // Special mapping function for opposite extractions (only extraction_id, sequence, status, is_default)
      function mapOppositeExtractions(arr: any[]) {
        if (!Array.isArray(arr)) return []
        const pickId = (item: any) =>
          Number(
            item?.extraction_id ??
              item?.id ??
              item?.extraction?.id ??
              item?.pivot?.extraction_id,
          )
        return arr
          .map((item, idx) => ({
            extraction_id: pickId(item),
            sequence: item.sequence && item.sequence >= 1 ? item.sequence : idx + 1,
            status: (item.status === "Inactive" ? "Inactive" : "Active") as "Active" | "Inactive",
            is_default: (item.is_default === "Yes" ? "Yes" : "No") as "Yes" | "No",
          }))
          .filter((row) => Number.isFinite(row.extraction_id) && row.extraction_id > 0)
      }

      // Special mapping function for addons with quantity and is_default fields
      function mapAddons(arr: any[]) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => {
          // Handle price: convert to number, default to empty string if missing/invalid
          let price: string | number = ""
          if (item.price !== undefined && item.price !== null && item.price !== "") {
            const parsedPrice = typeof item.price === "number" ? item.price : parseFloat(item.price)
            if (!Number.isNaN(parsedPrice) && parsedPrice >= 0) {
              price = Math.min(parsedPrice, 999999.99)
            }
          }

          const isDefaultYes = item.is_default === "Yes"
          let quantity: number | "" = ""
          if (isDefaultYes) {
            if (item.quantity !== undefined && item.quantity !== null && item.quantity !== "") {
              const parsedQuantity =
                typeof item.quantity === "number" ? item.quantity : parseInt(String(item.quantity), 10)
              if (!Number.isNaN(parsedQuantity) && parsedQuantity >= 0) {
                quantity = Math.floor(parsedQuantity)
              }
            }
          }

          return {
            addon_id: item.addon_id ?? item.id,
            sequence: item.sequence && item.sequence >= 1 ? item.sequence : idx + 1,
            status: item.status || (item.is_default === "Yes" ? "Active" : "Inactive"),
            is_default: (item.is_default === "Yes" ? "Yes" : "No") as "Yes" | "No",
            price: price,
            quantity: quantity,
          }
        })
      }

      // Prefer grade_details if present, else grades
      let gradesArr: any[] = []
      if (Array.isArray(editingProduct.grade_details) && editingProduct.grade_details.length > 0) {
        gradesArr = editingProduct.grade_details
      } else if (Array.isArray(editingProduct.grades) && editingProduct.grades.length > 0) {
        gradesArr = editingProduct.grades
      }

      if (gradesArr.length === 0 && Array.isArray(editingProduct.grades) && editingProduct.grades.length > 0) {
        gradesArr = editingProduct.grades.map((g: any, idx: number) => ({
          grade_id: g.grade_id ?? g.id,
          sequence: g.sequence ?? idx + 1,
          status: g.status || (g.is_default === "Yes" ? "Active" : "Inactive"),
          is_default: g.is_default === "Yes" ? "Yes" : "No",
          price: g.price ?? "",
        }))
      }

      // Set has_grade_based_pricing to "Yes" if there are selected grades
      const hasGradeBasedPricing =
        Array.isArray(gradesArr) && gradesArr.length > 0 ? "Yes" : (editingProduct.has_grade_based_pricing || "No")

      // Fix: ensure type is always a valid value
      let mappedType: "Upper" | "Lower" | "Both" = "Both"
      if (editingProduct.type === "Upper" || editingProduct.type === "Lower" || editingProduct.type === "Both") {
        mappedType = editingProduct.type
      }

      // Find category_id from subcategory_id if available
      let categoryId: number | null = null
      if (editingProduct.subcategory?.id || editingProduct.subcategory_id) {
        const subcategoryId = editingProduct.subcategory?.id || editingProduct.subcategory_id
        const category = categoriesWithSubcategories.find(cat =>
          cat.subcategories?.some((sub: any) => sub.id === subcategoryId)
        )
        if (category) {
          categoryId = category.id
        }
      }
      // Fallback: use category info directly from the editing product if lookup failed
      if (!categoryId) {
        categoryId = editingProduct.subcategory?.category_id || editingProduct.subcategory?.category?.id || null
      }

      // Determine base_price: use default grade price if available and not empty, else use response price
      const mappedGrades = mapWithStatus(gradesArr, "grade_id")
      // Check both base_price and price from response
      let basePrice = editingProduct.base_price ?? editingProduct.price ?? ""
      // Store the API price so handleUpdateSection can always send a valid price
      apiPriceRef.current = basePrice !== "" ? basePrice : null
      
      if (mappedGrades.length > 0) {
        // First, try to find default grade with price (price must be > 0)
        const defaultGrade = mappedGrades.find((g: any) => {
          const price = typeof g.price === "number" ? g.price : parseFloat(g.price)
          return g.is_default === "Yes" && !isNaN(price) && price > 0
        })
        if (defaultGrade) {
          const price = typeof defaultGrade.price === "number" ? defaultGrade.price : parseFloat(defaultGrade.price)
          basePrice = price.toString()
        } else {
          // If no default grade with price, find any grade with price (price must be > 0)
          const gradeWithPrice = mappedGrades.find((g: any) => {
            const price = typeof g.price === "number" ? g.price : parseFloat(g.price)
            return !isNaN(price) && price > 0
          })
          if (gradeWithPrice) {
            const price = typeof gradeWithPrice.price === "number" ? gradeWithPrice.price : parseFloat(gradeWithPrice.price)
            basePrice = price.toString()
          }
          // If no grade has price, keep the response base_price or price (or empty string)
        }
      }

      const strategyForm = teethStrategyApiToForm(editingProduct.teeth_pricing_strategy)
      const useGradeRowForTeeth = hasGradeBasedPricing === "Yes" && mappedGrades.length > 0
      const teethHydrate = useGradeRowForTeeth
        ? hydrateTeethPricingFieldsFromDefaultGrade(mappedGrades, strategyForm)
        : hydrateProductLevelTeethPricingFromApi(editingProduct as Record<string, unknown>, strategyForm)
      const variationForm = mapApiVariationsToForm(editingProduct)

      const formValues: ProductCreateForm = {
        name: editingProduct.name || "",
        code: editingProduct.code || "",
        category_id: categoryId,
        subcategory_id: editingProduct.subcategory?.id || editingProduct.subcategory_id || null,
        type: mappedType, // <-- always valid
        status: editingProduct.status || "Active",
        sequence: editingProduct.sequence || 1,
        description: editingProduct.description || "",
        grades: mappedGrades,
        stages: (() => {
          const stageSource = editingProduct.stage_details && editingProduct.stage_details.length
            ? editingProduct.stage_details
            : (editingProduct.stages || [])
          const mapped = mapStages(stageSource)
          // If stage_grade_details exist, build grade_prices per stage from that flat array
          if (Array.isArray(editingProduct.stage_grade_details) && editingProduct.stage_grade_details.length > 0) {
            return mapped.map((stage: any) => {
              const gradePrices: Record<string | number, string> = {}
              editingProduct.stage_grade_details.forEach((sgd: any) => {
                if ((sgd.stage_id ?? sgd.id) === stage.stage_id) {
                  const gradeId = sgd.grade_id
                  const price = sgd.price !== undefined && sgd.price !== null ? String(sgd.price) : ""
                  gradePrices[gradeId] = price
                }
              })
              return { ...stage, grade_prices: gradePrices }
            })
          }
          return mapped
        })(),
        impressions:
          editingProduct.impression_details && editingProduct.impression_details.length
            ? mapWithStatus(editingProduct.impression_details, "impression_id")
            : mapWithStatus(editingProduct.impressions, "impression_id"),
        gum_shades: normalizeSinglePreferredShadeRow(
          (editingProduct.gum_shade_details && editingProduct.gum_shade_details.length
            ? mapWithStatus(editingProduct.gum_shade_details, "gum_shade_id")
            : mapWithStatus(editingProduct.gum_shades, "gum_shade_id")) as any,
        ),
        teeth_shades: normalizeSinglePreferredShadeRow(
          (editingProduct.teeth_shade_details && editingProduct.teeth_shade_details.length
            ? mapWithStatus(editingProduct.teeth_shade_details, "teeth_shade_id")
            : mapWithStatus(editingProduct.teeth_shades, "teeth_shade_id")) as any,
        ),
        materials:
          editingProduct.material_details && editingProduct.material_details.length
            ? mapWithStatus(editingProduct.material_details, "material_id")
            : mapWithStatus(editingProduct.materials, "material_id"),
        retentions:
          editingProduct.retention_details && editingProduct.retention_details.length
            ? mapWithStatus(editingProduct.retention_details, "retention_id")
            : mapWithStatus(editingProduct.retentions, "retention_id"),
        retention_options: hydrateRetentionOptionsFromProduct(editingProduct as Record<string, unknown>),
        addons:
          editingProduct.addon_details && editingProduct.addon_details.length
            ? mapAddons(editingProduct.addon_details)
            : mapAddons(editingProduct.addons || []),
        has_grade_based_pricing: hasGradeBasedPricing,
        default_grade_id: editingProduct.default_grade_id,
        enable_auto_billing: editingProduct.enable_auto_billing || "Yes",
        auto_billing_days: editingProduct.auto_billing_days || 31,
        is_single_stage: editingProduct.is_single_stage || "No",
        is_splinted: editingProduct.is_splinted || "No",
        gender_required: editingProduct.gender_required || "No",
        age_required: editingProduct.age_required || "No",
        link_all_addons: editingProduct.link_all_addons || "No",
        apply_retention_mechanism: editingProduct.apply_retention_mechanism || "No",
        retention_type: editingProduct.retention_type,
        show_to_all_lab: editingProduct.show_to_all_lab || "Yes",
        office_visibilities: editingProduct.office_visibilities || [],
        impression_group_id: editingProduct.impression_group_id,
        gum_shade_group_id: editingProduct.gum_shade_group_id,
        teeth_shade_group_id: editingProduct.teeth_shade_group_id,
        material_group_id: editingProduct.material_group_id,
        addon_group_id: editingProduct.addon_group_id,
        office_pricing: editingProduct.office_pricing || [],
        office_grade_pricing: editingProduct.office_grade_pricing || [],
        office_stage_pricing: editingProduct.office_stage_pricing || [],
        office_stage_grade_pricing: editingProduct.office_stage_grade_pricing || [],
        is_teeth_based_price:
          editingProduct.is_teeth_based_price === "Yes" ||
          editingProduct.is_teeth_based_price === true ||
          editingProduct.is_teeth_based_price === "yes"
            ? "Yes"
            : "No",
        show_jaw_photo: productHasAnyJawPhotoUrls(editingProduct)
          ? "Yes"
          : (editingProduct.show_jaw_photo || "No"),
        base_price: basePrice, // <-- use grade price if available, else response price
        extractions: mapExtractions(editingProduct.extractions || []),
        opposite_extractions: mapOppositeExtractions(editingProduct.opposite_extractions || []),
        apply_same_status_to_opposing: (editingProduct.opposite_extractions && editingProduct.opposite_extractions.length > 0) ? false : (editingProduct.apply_same_status_to_opposing ?? true),
        request_opposing_extraction: editingProduct.opposite_impression !== "No" && (editingProduct.opposite_impression === "Yes" || editingProduct.opposite_impression === true || editingProduct.opposite_impression === 1 || editingProduct.request_opposing_extraction === true || editingProduct.request_opposing_extraction === 1 || (Array.isArray(editingProduct.opposite_extractions) && editingProduct.opposite_extractions.length > 0)),
        min_days_to_process: editingProduct.min_days_to_process ?? null,
        max_days_to_process: editingProduct.max_days_to_process ?? null,
        teeth_pricing_type: strategyForm,
        advance_fields: hydrateAdvanceFieldsFormFromProduct(editingProduct as Record<string, unknown>),
        enable_default_tooth_chart:
          editingProduct.has_default_tooth_chart === "Yes" ||
          editingProduct.enable_default_tooth_chart === "Yes"
            ? "Yes"
            : "No",
        allow_select_only_implant:
          editingProduct.allow_select_only_implant === "Yes" ? "Yes" : "No",
        enable_custom_label:
          editingProduct.enable_custom_label === "Yes" ? "Yes" : "No",
        hide_reference_teeth_selection:
          editingProduct.hide_reference_teeth_selection === "Yes" ? "Yes" : "No",
        custom_label:
          typeof editingProduct.custom_label === "string" ? editingProduct.custom_label : "",
        default_tooth_chart: hydrateDefaultToothChartFromProduct(
          editingProduct as Record<string, unknown>,
          (() => {
            const exts = editingProduct.extractions || []
            const def = exts.find((e: { is_default?: string }) => e.is_default === "Yes")
            return def ? Number((def as { extraction_id: number }).extraction_id) : null
          })(),
        ),
        ...teethHydrate,
        ...variationForm,
      }
      reset(formValues)
      setJawPhotos(jawPhotosStateFromProduct(editingProduct))
      // Conditionally-rendered fields (min/max_days_to_process, is_teeth_based_price) are
      // synced in ProductDetailsSection via useEffect after their Controllers mount.
      if (Array.isArray(editingProduct.opposite_extractions) && editingProduct.opposite_extractions.length > 0) {
        const opp = mapOppositeExtractions(editingProduct.opposite_extractions)
        const syncOpposite = () => {
          setValue("opposite_extractions", opp, { shouldDirty: false, shouldValidate: false })
          setValue("apply_same_status_to_opposing", false, { shouldDirty: false, shouldValidate: false })
        }
        syncOpposite()
        queueMicrotask(syncOpposite)
      }
      // Re-apply request_opposing_extraction after reset — zodResolver default(false) can override the value
      {
        const shouldCheck = editingProduct.opposite_impression !== "No" && (editingProduct.opposite_impression === "Yes" || editingProduct.opposite_impression === true || editingProduct.opposite_impression === 1 || editingProduct.request_opposing_extraction === true || editingProduct.request_opposing_extraction === 1 || (Array.isArray(editingProduct.opposite_extractions) && editingProduct.opposite_extractions.length > 0))
        setValue("request_opposing_extraction", shouldCheck, { shouldDirty: false, shouldValidate: false })
        queueMicrotask(() => {
          setValue("request_opposing_extraction", shouldCheck, { shouldDirty: false, shouldValidate: false })
        })
      }
      // Signal that we need to capture initial values from useWatch on its next emission
      // This ensures the baseline matches exactly what useWatch returns, avoiding false positives
      setPendingInitialCapture(true)
      clearValidationErrors()
      setCustomGradeNames({}) // Clear custom grade names when editing
      setCustomImpressionNames({}) // Clear custom impression names when editing
      setCustomGumShadeNames({}) // Clear custom gum shade names when editing
      setCustomTeethShadeNames({}) // Clear custom teeth shade names when editing
      // Initialize section toggles from product_configurations (has_* flags). Default true when null.
      const sectionsFromApi = buildSectionsStateFromProduct(editingProduct)
      setSections((prev) => ({ ...prev, ...sectionsFromApi }))
      setInitialSections(sectionsFromApi)
      // Extract releasing stage IDs from fetched stage data (is_releasing_stage === "Yes")
      const stageSource = editingProduct.stage_details && editingProduct.stage_details.length
        ? editingProduct.stage_details
        : (editingProduct.stages || [])
      const fetchedReleasingIds = (stageSource as any[])
        .filter((s: any) => s.is_releasing_stage === "Yes")
        .map((s: any) => s.stage_id ?? s.id)
      setReleasingStageIds(fetchedReleasingIds)
      setInitialReleasingStageIds(fetchedReleasingIds)
    } else if (isOpen && !editingProduct) {
      // Reset to initial values (code will be generated from name)
      const initialValues = getInitialFormValues()
      reset(initialValues)
      setJawPhotos(jawPhotosStateFromProduct(null))
      setInitialFormValues(null) // Clear initial values for new product
      clearValidationErrors()
      setCustomGradeNames({}) // Clear custom grade names for new product
      setCustomImpressionNames({}) // Clear custom impression names for new product
      setCustomGumShadeNames({}) // Clear custom gum shade names for new product
      setCustomTeethShadeNames({}) // Clear custom teeth shade names for new product
      setReleasingStageIds([]) // Reset releasing stages for new product
      setInitialReleasingStageIds([]) // Reset initial releasing stages for new product
      // Reset sections to defaults for new product
      setSections({
        productDetails: true,
        variation: false,
        grades: true,
        stages: true,
        impressions: true,
        gumShade: true,
        teethShade: true,
        material: true,
        addOns: true,
        retention: true,
        advanceField: true,
        extractions: true,
        visibilityManagement: true,
      })
      setInitialSections(null)
      setSectionWasToggled(false)
    }
  }, [isOpen, editingProduct, reset, clearValidationErrors, categoriesWithSubcategories])

  const getValidationError = useCallback((fieldName: string) => {
    // Check exact match first
    const exactMatch = validationErrors.find((error) => error.field === fieldName)
    if (exactMatch) return exactMatch.message
    
    // Check if it's a nested field (e.g., extractions.0.max_teeth should match "extractions")
    const nestedMatch = validationErrors.find((error) => error.field.startsWith(`${fieldName}.`))
    if (nestedMatch) return nestedMatch.message
    
    return undefined
  }, [validationErrors])

  const sectionHasErrors = useCallback((sectionFields: string[]) => {
    return sectionFields.some((field) => validationErrors.some((error) => error.field.startsWith(field)))
  }, [validationErrors])

  const editingProductId = editingProduct?.id
  const toggleSection = useCallback((section: string) => {
    // Prevent enabling stages when product is single stage
    if (section === "stages" && watchedIsSingleStage === "Yes") return
    setSections((prev) => {
      if (!(section in prev)) return prev
      return { ...prev, [section]: !prev[section as keyof typeof prev] }
    })
    if (editingProductId) {
      setSectionWasToggled(true)
    }
  }, [editingProductId, watchedIsSingleStage])

  // Hydrate section toggles + baseline before paint so hasSectionToggleChanges works (e.g. Main Product Fields / extractions)
  // and the per-tab "Update" button appears without relying on useEffect-only initialSections.
  // Only when opening the modal or switching products (id) — not on every editingProduct refetch (same id).
  useLayoutEffect(() => {
    if (!isOpen || !editingProduct?.id) return
    const next = buildSectionsStateFromProduct(editingProduct)
    setSections((prev) => ({ ...prev, ...next }))
    setInitialSections(next)
    setSectionWasToggled(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentionally only when modal opens or product id changes
  }, [isOpen, editingProduct?.id])

  // Track previous is_single_stage to only react to user changes, not initial mount
  const prevIsSingleStageRef = useRef<string | undefined>(undefined)
  useEffect(() => {
    // Skip the very first render — initial sections are already set from editingProduct
    if (prevIsSingleStageRef.current === undefined) {
      prevIsSingleStageRef.current = watchedIsSingleStage || "No"
      return
    }
    // Only act when the value actually changed
    if (prevIsSingleStageRef.current !== watchedIsSingleStage) {
      prevIsSingleStageRef.current = watchedIsSingleStage || "No"
      if (watchedIsSingleStage === "Yes") {
        setSections((prev) => ({ ...prev, stages: false }))
        setValue("stages", [], { shouldDirty: true })
        setReleasingStageIds([])
      } else if (watchedIsSingleStage === "No") {
        setSections((prev) => ({ ...prev, stages: true }))
      }
    }
  }, [watchedIsSingleStage, setValue, setReleasingStageIds])


  // When a product slip section toggle is off: clear matching form fields so has_* flags and payloads stay aligned.
  // (Backend can infer has_*=true if relation arrays are sent without explicit flags — empty arrays + explicit has_* avoid that.)
  // When grades toggle is ON: sync the grade-based pricing radio to "Yes"
  useEffect(() => {
    // In edit mode, `sections` is hydrated from API on open. While we are still capturing the initial
    // useWatch snapshot (`pendingInitialCapture`), avoid marking the form dirty for these sync writes.
    const shouldMarkDirty = !(editingProduct?.id && pendingInitialCapture)

    if (!sections.grades) {
      setValue("has_grade_based_pricing", "No", { shouldDirty: shouldMarkDirty })
      setValue("grades", [], { shouldDirty: shouldMarkDirty })
    } else {
      setValue("has_grade_based_pricing", "Yes", { shouldDirty: shouldMarkDirty })
    }
    if (!sections.stages) {
      setValue("stages", [], { shouldDirty: shouldMarkDirty })
      setReleasingStageIds([])
    }
    if (!sections.impressions) {
      setValue("impressions", [], { shouldDirty: shouldMarkDirty })
    }
    if (!sections.gumShade) {
      setValue("gum_shades", [], { shouldDirty: shouldMarkDirty })
    }
    if (!sections.teethShade) {
      setValue("teeth_shades", [], { shouldDirty: shouldMarkDirty })
    }
    if (!sections.material) {
      setValue("materials", [], { shouldDirty: shouldMarkDirty })
    }
    if (!sections.addOns) {
      setValue("addons", [], { shouldDirty: shouldMarkDirty })
    }
    if (!sections.extractions) {
      setValue("extractions", [], { shouldDirty: shouldMarkDirty })
      setValue("opposite_extractions", [], { shouldDirty: shouldMarkDirty })
    }
    if (!sections.variation) {
      setValue("enable_tooth_count_variation", "No", { shouldDirty: shouldMarkDirty })
      setValue("tooth_count_variations", [], { shouldDirty: shouldMarkDirty })
    } else {
      setValue("enable_tooth_count_variation", "Yes", { shouldDirty: shouldMarkDirty })
    }
  }, [
    sections.grades,
    sections.variation,
    sections.stages,
    sections.impressions,
    sections.gumShade,
    sections.teethShade,
    sections.material,
    sections.addOns,
    sections.extractions,
    setValue,
    setReleasingStageIds,
    editingProduct?.id,
    pendingInitialCapture,
  ])

  const toggleExpanded = useCallback((section: string) => {
    setExpandedSections((prev) => ({
      ...prev,
      [section]: !prev[section],
    }))
  }, [])

  const toggleMaximize = useCallback(() => {
    setIsMaximized(!isMaximized)
  }, [isMaximized])

  const handleClose = useCallback(() => {
    if (isDirty) {
      setShowDiscardDialog(true)
    } else {
      reset()
      clearValidationErrors()
      setVisibleTabs(new Set(["details"])) // Reset to only first tab
      onClose()
    }
  }, [isDirty, reset, clearValidationErrors, onClose])

  const handleDiscard = useCallback(() => {
    setShowDiscardDialog(false)
    reset()
    clearValidationErrors()
    setCustomGradeNames({}) // Clear custom grade names
    setCustomImpressionNames({}) // Clear custom impression names
    setCustomGumShadeNames({}) // Clear custom gum shade names
    setCustomTeethShadeNames({}) // Clear custom teeth shade names
    setReleasingStageIds([]) // Reset releasing stages
    setVisibleTabs(new Set(["details"])) // Reset to only first tab
    onClose()
  }, [reset, clearValidationErrors, onClose])

  const handleKeepEditing = useCallback(() => {
    setShowDiscardDialog(false)
  }, [])

  const handleToggleSelection = useCallback(
    (
      fieldName: keyof ProductCreateForm,
      itemId: number,
      itemSequence: number,
      extraProps: Record<string, any> = {},
    ) => {
      const currentList = watch(fieldName)
      let list: any[] = []

      let idKey = "id"
      if (fieldName === "grades") idKey = "grade_id"
      else if (fieldName === "stages") idKey = "stage_id"
      else if (fieldName === "impressions") idKey = "impression_id"
      else if (fieldName === "gum_shades") idKey = "gum_shade_id"
      else if (fieldName === "teeth_shades") idKey = "teeth_shade_id"
      else if (fieldName === "materials") idKey = "material_id"
      else if (fieldName === "retentions") idKey = "retention_id"
      else if (fieldName === "addons") idKey = "addon_id"

      if (Array.isArray(currentList)) {
        list = currentList
      }

      const isSelected = list?.some((item) => item[idKey] === itemId)

      if (isSelected) {
        setValue(
          fieldName,
          list.filter((item) => item[idKey] !== itemId),
          { shouldDirty: true },
        )
      } else {
        const newSequence = (() => {
          if (list.length === 0) return 1
          const maxSequence = Math.max(...list.map((item) => item.sequence || 0))
          return maxSequence + 1
        })()

        const baseObject = {
          [idKey]: itemId,
          sequence: newSequence,
          ...extraProps,
        }

        if (["grades", "stages", "impressions"].includes(fieldName)) {
          baseObject.status = "Active"
        }

        setValue(fieldName, [...list, baseObject], { shouldDirty: true })
      }
    },
    [watch, setValue],
  )

  const handleStageToggle = useCallback(
    (stageId: number, stageSequence: number, extraProps: Record<string, any> = {}) => {
      setTimeout(() => {
        handleToggleSelection("stages", stageId, stageSequence, extraProps)
      }, 0)
    },
    [handleToggleSelection],
  )

  const handleStageReorder = useCallback(
    (reorderedStages: any[]) => {
      setTimeout(() => {
        setValue("stages", reorderedStages, { shouldDirty: true })
      }, 0)
    },
    [setValue],
  )

  const handleGradeDefaultChange = useCallback(
    (gradeId: number, isDefault: "Yes" | "No") => {
      const currentGrades = watch("grades") || []
      const updatedGrades = currentGrades.map((grade) => ({
        ...grade,
        is_default: "No" as "Yes" | "No",
      }))
      const finalGrades = updatedGrades.map((grade) =>
        grade.grade_id === gradeId
          ? { ...grade, is_default: isDefault }
          : grade,
      )
      setValue("grades", finalGrades, { shouldDirty: true })
    },
    [watch, setValue],
  )

  const handleOfficeVisibilityChange = useCallback(
    (officeId: number, isVisible: boolean) => {
      const currentVisibilities = watch("office_visibilities") || []
      setValue(
        "office_visibilities",
        currentVisibilities.map((office) =>
          office.office_id === officeId
            ? { ...office, is_visible: (isVisible ? "Yes" : "No") as "Yes" | "No" }
            : office,
        ),
        { shouldDirty: true },
      )
    },
    [watch, setValue],
  )

  const onSubmit = async (data: ProductCreateForm) => {
    clearValidationErrors()

    const fail = firstProductModalValidationFailure({ ...data } as Record<string, unknown>, {
      sections: {
        impressions: sections.impressions,
        gumShade: sections.gumShade,
        teethShade: sections.teethShade,
        material: sections.material,
        addOns: sections.addOns,
        retention: sections.retention,
        grades: sections.grades,
        stages: sections.stages,
        variation: sections.variation,
      },
      enforceLabPricing,
      isSingleStage: data.is_single_stage === "Yes",
      isSuperAdmin: userRole === "superadmin",
      masterGrades: masterGradesForValidation,
      jawPhotos,
    })
    setManualSlipRelationErrors(fail?.allErrors ?? [])
    if (fail) {
      toast({
        title: "Validation Error",
        description: fail.errors[0].message,
        variant: "destructive",
      })
      setVisibleTabs((prev) => new Set([...prev, fail.tabId]))
      setActiveTab(fail.tabId)
      return
    }

    // Helper to ensure sequence and status for array fields
    function ensureSequenceAndStatus(arr: any[], idKey: string) {
      if (!Array.isArray(arr)) return []
      return arr.map((item, idx) => {
        const baseItem = {
          ...item,
          [idKey]: item[idKey],
          // Ensure sequence is at least 1 (fix for 0 values)
          sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
          status: item.status || "Active",
        }
        
        // For grades, explicitly preserve is_default and price
        if (idKey === 'grade_id') {
          return {
            ...baseItem,
            is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
            price: item.price !== undefined ? item.price : "",
            markup_percent: item.markup_percent,
            first_tooth_price: item.first_tooth_price,
            additional_tooth_price: item.additional_tooth_price,
            teeth_price_tiers: item.teeth_price_tiers,
          }
        }
        
        // For addons, explicitly preserve is_default, price, and quantity
        if (idKey === 'addon_id') {
          return {
            ...baseItem,
            is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
            price: item.price !== undefined ? item.price : "",
            quantity: item.quantity !== undefined ? item.quantity : "",
          }
        }
        
        // For stages, explicitly preserve economy_price, standard_price, grade_prices, days, and is_default
        if (idKey === 'stage_id') {
          return {
            ...baseItem,
            economy_price: item.economy_price !== undefined ? item.economy_price : "",
            standard_price: item.standard_price !== undefined ? item.standard_price : "",
            grade_prices: item.grade_prices !== undefined ? item.grade_prices : {},
            days: item.days !== undefined ? item.days : "",
            is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
            allocation_percent: item.allocation_percent,
          }
        }

        if (idKey === "gum_shade_id" || idKey === "teeth_shade_id") {
          return {
            [idKey]: item[idKey],
            sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
            status: item.status || "Active",
            is_preferred: item.is_preferred === "Yes" || item.is_preferred === true ? "Yes" : "No",
          }
        }
        
        return baseItem
      })
    }

    // Special handler for extractions to clean up extra fields
    function ensureExtractions(arr: any[]) {
      if (!Array.isArray(arr)) return []
      return arr.map((item, idx) => ({
        extraction_id: item.extraction_id ?? item.id,
        // Ensure sequence is at least 1 (fix for 0 values)
        sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
        status: item.status || "Active",
        // Include is_default, is_required, is_optional fields (default to "No" if not present)
        is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
        is_required: item.is_required === "Yes" || item.is_required === true ? "Yes" : "No",
        is_optional: item.is_optional === "Yes" || item.is_optional === true ? "Yes" : "No",
        // Only include optional fields if they exist and are valid
        min_teeth: item.min_teeth && item.min_teeth >= 1 ? item.min_teeth : undefined,
        max_teeth: item.max_teeth && item.max_teeth >= 1 ? item.max_teeth : undefined,
      })).filter(item => item.extraction_id) // Remove any items without extraction_id
    }

    // Special handler for opposite extractions - only includes extraction_id, sequence, status, is_default
    function ensureOppositeExtractions(arr: any[]) {
      if (!Array.isArray(arr)) return []
      return arr.map((item, idx) => ({
        extraction_id: item.extraction_id ?? item.id,
        // Ensure sequence is at least 1 (fix for 0 values)
        sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
        status: item.status || "Active",
        // Only is_default field for opposite extractions
        is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
      })).filter(item => item.extraction_id) // Remove any items without extraction_id
    }

    let payload: any = { ...data }
    
    // Remove category_id from payload (it's UI-only for filtering subcategories)
    delete payload.category_id

    // Always send the full form on create and update (no change-diff trimming)
    console.log(
      editingProduct ? "🔄 Update Mode: Sending full form fields" : "➕ Create Mode: Sending all fields",
      payload,
    )
    
    // Preserve persisted Yes if form value was lost (undefined) during another-tab save
    const teethFromForm = data.is_teeth_based_price
    const teethFromProduct = editingProduct?.is_teeth_based_price
    const teethOn =
      teethFromForm === "Yes" ||
      teethFromForm === true ||
      teethFromForm === "yes" ||
      ((teethFromForm === undefined || teethFromForm === null || teethFromForm === "") &&
        (teethFromProduct === "Yes" || teethFromProduct === true || teethFromProduct === "yes"))
    payload.is_teeth_based_price = teethOn ? "Yes" : "No"
    data.is_teeth_based_price = payload.is_teeth_based_price

    // show_jaw_photo
    payload.show_jaw_photo = (data as any).show_jaw_photo === "Yes" ? "Yes" : "No"

    // jaw_photos: only include slots that are new base64 uploads (start with data:image/)
    const jawPhotoPayload: Record<string, string | null> = {}
    let hasJawPhotoChange = false
    const existingJawFromApi = jawPhotosStateFromProduct(editingProduct ?? null)
    ;(["upper", "lower", "both"] as const).forEach((slot) => {
      const val = jawPhotos[slot]
      if (val && val.startsWith("data:image/")) {
        jawPhotoPayload[slot] = val
        hasJawPhotoChange = true
      } else if (val === null) {
        // Explicitly removed
        const existingUrl = existingJawFromApi[slot]
        if (existingUrl) {
          jawPhotoPayload[slot] = null
          hasJawPhotoChange = true
        }
      }
    })
    if (hasJawPhotoChange) {
      payload.jaw_photos = jawPhotoPayload
    }

    // Handle apply_same_status_to_opposing checkbox logic
    // If checked, send empty array for opposite_extractions
    if (data.apply_same_status_to_opposing === true) {
      payload.opposite_extractions = []
    }

    // Always process and include all relation arrays from the current form
    const arrayFields = [
      { key: 'grades', idKey: 'grade_id', processor: ensureSequenceAndStatus },
      { key: 'stages', idKey: 'stage_id', processor: ensureSequenceAndStatus },
      { key: 'impressions', idKey: 'impression_id', processor: ensureSequenceAndStatus },
      { key: 'gum_shades', idKey: 'gum_shade_id', processor: ensureSequenceAndStatus },
      { key: 'teeth_shades', idKey: 'teeth_shade_id', processor: ensureSequenceAndStatus },
      { key: 'materials', idKey: 'material_id', processor: ensureSequenceAndStatus },
      { key: 'retentions', idKey: 'retention_id', processor: ensureSequenceAndStatus },
      { key: 'addons', idKey: 'addon_id', processor: ensureSequenceAndStatus },
      { key: 'extractions', idKey: 'extraction_id', processor: ensureExtractions },
      { key: 'opposite_extractions', idKey: 'extraction_id', processor: ensureOppositeExtractions },
    ]

    const formRowArrays = data as Record<string, unknown>

    arrayFields.forEach(({ key, idKey, processor }) => {
      // Special handling for opposite_extractions when apply_same_status_to_opposing is true
      if (key === 'opposite_extractions' && data.apply_same_status_to_opposing === true) {
        // Already set to empty array above, ensure it stays in payload
        payload.opposite_extractions = []
        return
      }
      
      const sourceFromForm = Array.isArray(formRowArrays[key]) ? (formRowArrays[key] as any[]) : []

      if (processor === ensureExtractions) {
        payload[key] = ensureExtractions(sourceFromForm)
      } else if (processor === ensureOppositeExtractions) {
        payload[key] = ensureOppositeExtractions(sourceFromForm)
      } else {
        payload[key] = ensureSequenceAndStatus(sourceFromForm, idKey)
      }
    })

    {
      const key = "advance_fields" as const
      const raw =
        payload[key] !== undefined && payload[key] !== null ? payload[key] : data[key]
      payload[key] = serializeAdvanceFieldsForApi(Array.isArray(raw) ? raw : [])
    }

    // Add customer_id for lab library roles (lab_admin, lab_user, lab_driver)
    // Must be set before price block so the fallback can check for customer_id
    {
      const libraryCustomerId = resolveLibraryCustomerId(user) ?? getCustomerId(user)
      if (libraryCustomerId) {
        payload.customer_id = payload.customer_id ?? libraryCustomerId
      }
    }

    // If grades are enabled (has_grade_based_pricing === "Yes"), set base_price from default grade
    if (data.has_grade_based_pricing === "Yes" && payload.grades?.length > 0) {
      const defaultGrade = payload.grades?.find((g: any) => g.is_default === "Yes")
      if (defaultGrade && defaultGrade.price) {
        payload.base_price = defaultGrade.price
        setValue("base_price", defaultGrade.price, { shouldDirty: true, shouldValidate: true })
      }
    }
    // Always send base_price and price — backend requires price when customer_id is present.
    // Try multiple sources to find a valid base price value.
    {
      const candidates = [
        payload.base_price,
        data.base_price,
        watchedBasePrice,
        editingProduct?.base_price,
        editingProduct?.price,
        apiPriceRef.current,
      ]
      console.log('💰 Price candidates (onSubmit):', candidates.map((v, i) => `[${i}]=${JSON.stringify(v)}`))
      let resolvedPrice: number | undefined
      let resolvedBasePrice: any
      for (const val of candidates) {
        if (val === undefined || val === null || val === "") continue
        const num = typeof val === "string" ? parseFloat(val) : Number(val)
        if (!isNaN(num) && num >= 0) {
          resolvedPrice = num
          resolvedBasePrice = val
          break
        }
      }
      if (resolvedPrice !== undefined) {
        payload.base_price = resolvedBasePrice
        payload.price = resolvedPrice
      } else {
        payload.price = 0
      }
      console.log('💰 Resolved price:', payload.price, 'base_price:', payload.base_price)
    }

    // Add image only if user selected a new one (base64 data URL)
    if (imageBase64 && typeof imageBase64 === 'string' && imageBase64.startsWith('data:image/')) {
      payload.image = imageBase64
    }

    // Always include opposite_impression (backend field) so toggling is always persisted
    payload.opposite_impression = data.request_opposing_extraction ? "Yes" : "No"

    // Product slip field flags: "Yes"/"No" for API (product_configurations)
    payload.has_stage = slipFlagToApi(sections.stages)
    payload.has_grade = slipFlagToApi(sections.grades)
    payload.has_gum_shade = slipFlagToApi(sections.gumShade)
    payload.has_teeth_shade = slipFlagToApi(sections.teethShade)
    payload.has_impression = slipFlagToApi(sections.impressions)
    payload.has_extraction = slipFlagToApi(sections.extractions)
    payload.has_retention = slipFlagToApi(sections.retention)
    payload.has_material = slipFlagToApi(sections.material)
    payload.has_addon = slipFlagToApi(sections.addOns)
    payload.has_advance_field = slipFlagToApi(sections.advanceField)

    // When section flags are false: send empty arrays so backend deletes relations (per Behavior: Skip Sync & Delete When False)
    if (!sections.extractions) {
      payload.extractions = []
      payload.opposite_extractions = []
      payload.hide_reference_teeth_selection = "No"
    }
    if (!sections.grades) payload.grades = []
    if (!sections.stages) payload.stages = []
    if (!sections.impressions) payload.impressions = []
    if (!sections.gumShade) payload.gum_shades = []
    if (!sections.teethShade) payload.teeth_shades = []
    if (!sections.material) payload.materials = []
    if (!sections.addOns) payload.addons = []
    payload.retentions = serializeRetentionsForProductApi(data.retentions ?? [])
    payload.retention_options = serializeRetentionOptionsForApi(
      data.retention_options ?? [],
      retentionOptionsCatalog.items,
    )

    const allocationError = validateStageAllocationPercents(payload.stages ?? data.stages, {
      isTeethBased: data.is_teeth_based_price === "Yes",
      isSuperAdmin: userRole === "superadmin",
    })
    if (allocationError) {
      toast({
        title: "Validation Error",
        description: allocationError,
        variant: "destructive",
      })
      return
    }

    finalizeLibraryProductApiPayload(payload as Record<string, unknown>, data, {
      variation: sections.variation,
    })
    applyDefaultToothChartToPayload(payload as Record<string, unknown>, data)
    if (Array.isArray(payload.stages)) {
      payload.stages = applyReleasingStageFlagsToStages(payload.stages, releasingStageIds)
    }

    let saveResult: ProductSaveResult = { success: false }
    try {
      if (editingProduct && editingProduct.id) {
        // min_days_to_process and max_days_to_process are automatically included from the form data
        saveResult = await updateProduct(editingProduct.id, payload, releasingStageIds)
      } else {
        saveResult = await createProduct(payload, releasingStageIds)
      }
    } catch (error: any) {
      const errorsSource = error?.errors || error?.raw?.errors || error?.raw?.data
      const backendErrors = flattenBackendErrors(errorsSource)
      if (backendErrors.length > 0) {
        setServerValidationErrors(backendErrors)
        toast({
          title: "Validation Error",
          description: backendErrors[0]?.message || "Failed to save product.",
          variant: "destructive",
        })
      } else {
        toast({
          title: "Error",
          description: error?.message || "Failed to save product.",
          variant: "destructive",
        })
      }
    }

    if (!saveResult.success) {
      toast({
        title: "Error",
        description: "Failed to update product. Please try again or check your connection.",
        variant: "destructive",
      })
      return
    }

    const hydrateAfterSaveLab = async (snapshot: Record<string, unknown> | null) => {
      const rid =
        editingProduct?.id ??
        (snapshot?.id !== undefined && snapshot?.id !== null
          ? typeof snapshot.id === "number"
            ? snapshot.id
            : typeof snapshot.id === "string" && /^\d+$/.test(String(snapshot.id).trim())
              ? Number.parseInt(String(snapshot.id), 10)
              : null
          : null)
      if (typeof rid !== "number" || !Number.isFinite(rid)) {
        return snapshot
      }
      if (!getProductDetail) return snapshot
      const detail = await getProductDetail(rid)
      if (detail && typeof detail === "object") {
        return detail as Record<string, unknown>
      }
      return snapshot
    }

    const mergedPersisted = await hydrateAfterSaveLab(saveResult.productSnapshot)
    if (mergedPersisted && onProductPersisted) {
      onProductPersisted(mergedPersisted)
    }

    toast({
      title: "Success",
      description: editingProduct?.id ? "Product updated successfully." : "Product created successfully.",
      variant: "default",
    })

    const teethOnSuccess = data.is_teeth_based_price === "Yes"
    setVisibleTabs(
      new Set(tabs.map((tab) => tab.id).filter((id) => id !== "variation" || teethOnSuccess)),
    )
    clearValidationErrors()
    try {
      setInitialFormValues(structuredClone(data) as ProductCreateForm)
    } catch {
      setInitialFormValues(JSON.parse(JSON.stringify(data)) as ProductCreateForm)
    }
    setInitialSections({ ...sections })
    setSectionWasToggled(false)
  }

  // Add a wrapper to log before calling onSubmit
  const handleFormSubmit = handleSubmit(
    (data) => {
      // Pre-process the data to set base_price from default grade before validation
      if (data.has_grade_based_pricing === "Yes" && data.grades && data.grades.length > 0) {
        const defaultGrade = data.grades.find((g: any) => g.is_default === "Yes")
        if (defaultGrade && defaultGrade.price) {
          data.base_price = defaultGrade.price
        }
      }
      
      onSubmit(data)
    },
    (errors) => {
      // Handle validation errors - show toast notification and jump to the owning tab
      const errorMessages = flattenErrors(errors)
      if (errorMessages.length > 0) {
        const firstError = errorMessages[0]
        toast({
          title: "Validation Error",
          description: `${firstError.field}: ${firstError.message}`,
          variant: "destructive",
        })
        const tabOrder = Object.keys(
          // prefer PRODUCT_MODAL_TAB_FIELD_PREFIXES order via tabHasValidationErrors
          {
            details: true,
            variation: true,
            grades: true,
            stages: true,
            impressions: true,
            gumShade: true,
            teethShade: true,
            material: true,
            addOns: true,
            toothChartConfigurations: true,
            advanceFields: true,
            visibility: true,
          },
        )
        const jumpTab = tabOrder.find((tabId) => tabHasValidationErrors(tabId, errorMessages))
        if (jumpTab) {
          setVisibleTabs((prev) => new Set([...prev, jumpTab]))
          setActiveTab(jumpTab)
        }
      }
    }
  )

  // Map tab IDs to their corresponding form fields
  const getSectionFields = (tabId: string): string[] => {
    const fieldMap: Record<string, string[]> = {
      details: ["name", "code", "subcategory_id", "type", "status", "sequence", "description", "is_single_stage", "is_splinted", "gender_required", "age_required", "min_days_to_process", "max_days_to_process", "enable_auto_billing", "auto_billing_days"],
      pricing: ["base_price", "is_teeth_based_price", "teeth_pricing_type", "teeth_price_per_tooth", "teeth_first_tooth_price", "teeth_additional_tooth_price", "teeth_custom_prices"],
      variation: ["enable_tooth_count_variation", "tooth_count_variations"],
      grades: ["grades", "has_grade_based_pricing", "default_grade_id"],
      stages: ["stages"],
      impressions: ["impressions", "impression_group_id", "request_opposing_extraction"],
      gumShade: ["gum_shades", "gum_shade_group_id"],
      teethShade: ["teeth_shades", "teeth_shade_group_id"],
      material: ["materials", "material_group_id"],
      addOns: ["addons", "addon_group_id", "link_all_addons"],
      toothChartConfigurations: [
        "retentions",
        "retention_options",
        "apply_retention_mechanism",
        "retention_type",
        "extractions",
        "opposite_extractions",
        "apply_same_status_to_opposing",
        "enable_default_tooth_chart",
        "allow_select_only_implant",
        "enable_custom_label",
        "hide_reference_teeth_selection",
        "custom_label",
        "default_tooth_chart",
      ],
      retention: ["retentions", "retention_options", "apply_retention_mechanism", "retention_type"],
      advanceFields: ["advance_fields"],
      extractions: ["extractions", "opposite_extractions", "apply_same_status_to_opposing", "hide_reference_teeth_selection"],
      visibility: ["show_to_all_lab", "office_visibilities"],
    }
    return fieldMap[tabId] || []
  }

  // Watch section fields to ensure reactivity when they change
  const sectionFields = useMemo(() => getSectionFields(activeTab), [activeTab])
  const watchedSectionFields = sectionFields.reduce((acc, field) => {
    acc[field] = watch(field as any)
    return acc
  }, {} as Record<string, any>)

  // Check if releasing stage IDs have changed from initial
  const hasReleasingStageChanges = useMemo(() => {
    if (releasingStageIds.length !== initialReleasingStageIds.length) return true
    const sortedCurrent = [...releasingStageIds].map(String).sort()
    const sortedInitial = [...initialReleasingStageIds].map(String).sort()
    return sortedCurrent.some((id, idx) => id !== sortedInitial[idx])
  }, [releasingStageIds, initialReleasingStageIds])

  // Section keys that map to backend has_* flags (product_configurations)
  const SECTION_TOGGLE_KEYS = ["variation", "grades", "stages", "impressions", "gumShade", "teethShade", "material", "addOns", "retention", "advanceField", "extractions"] as const

  // Check if any section toggle has changed from initial
  const hasSectionToggleChanges = useMemo(() => {
    if (!initialSections) return false
    return SECTION_TOGGLE_KEYS.some((key) => sections[key] !== initialSections[key])
  }, [sections, initialSections])

  // Watch all form values for manual deep comparison (replaces unreliable isDirty)
  const allFormValues = useWatch({ control })

  // Capture initial values from useWatch after form reset — ensures baseline matches useWatch output exactly
  // Wait for allFormValues to stabilize (no changes for 500ms) before capturing snapshot
  useEffect(() => {
    if (!pendingInitialCapture) return
    const timer = setTimeout(() => {
      setInitialFormValues(JSON.parse(JSON.stringify(allFormValues)))
      setPendingInitialCapture(false)
    }, 500)
    return () => clearTimeout(timer)
  }, [pendingInitialCapture, allFormValues])

  // Strip react-hook-form internal fields (like `id` on field arrays) for comparison
  const stripInternalIds = useCallback((obj: any): any => {
    if (Array.isArray(obj)) return obj.map(stripInternalIds)
    if (obj && typeof obj === "object" && !(obj instanceof Date)) {
      const cleaned: Record<string, any> = {}
      for (const [k, v] of Object.entries(obj)) {
        if (k === "id" && typeof v === "string" && v.length > 20) continue // RHF generated id
        cleaned[k] = stripInternalIds(v)
      }
      return cleaned
    }
    return obj
  }, [])

  /** True if RHF marked this subtree dirty (handles nested arrays e.g. tooth_count_variations). */
  const isSubtreeMarkedDirty = useCallback((marker: unknown): boolean => {
    if (marker === true) return true
    if (Array.isArray(marker)) return marker.some((x) => isSubtreeMarkedDirty(x))
    if (marker && typeof marker === "object") {
      return Object.values(marker as Record<string, unknown>).some((v) => isSubtreeMarkedDirty(v))
    }
    return false
  }, [])

  /** Current tab fields touched in RHF (covers setValue(..., shouldDirty: true); fixes Variation rows). */
  const hasCurrentSectionDirtyFields = useMemo(() => {
    if (!editingProduct?.id) return false
    const fields = getSectionFields(activeTab)
    const df = dirtyFields as Record<string, unknown>
    return fields.some((field) => isSubtreeMarkedDirty(df[field]))
  }, [editingProduct?.id, activeTab, dirtyFields, isSubtreeMarkedDirty])

  // Per-section comparison: only check if fields for the CURRENT tab changed from initial
  const hasCurrentSectionFieldChanges = useMemo(() => {
    if (!editingProduct || !editingProduct.id || !initialFormValues) return false
    try {
      const fields = getSectionFields(activeTab)
      if (fields.length === 0) return false
      const current = stripInternalIds(allFormValues)
      const initial = stripInternalIds(initialFormValues)
      for (const field of fields) {
        const curStr = JSON.stringify(current[field])
        const initStr = JSON.stringify(initial[field])
        if (curStr !== initStr) {
          return true
        }
      }
      return false
    } catch {
      return false
    }
  }, [editingProduct, allFormValues, initialFormValues, stripInternalIds, activeTab])

  // Per-section toggle comparison: only check if the current tab's section toggle changed
  const hasCurrentSectionToggleChange = useMemo(() => {
    if (!initialSections) return false
    // Map tab IDs to section toggle keys
    const tabToSectionKey: Record<string, string> = {
      variation: "variation",
      grades: "grades", stages: "stages", impressions: "impressions",
      gumShade: "gumShade", teethShade: "teethShade", material: "material",
      addOns: "addOns", toothChartConfigurations: "toothChartConfigurations", advanceFields: "advanceField",
    }
    const sectionKey = tabToSectionKey[activeTab]
    if (!sectionKey) return false
    return sections[sectionKey as keyof typeof sections] !== initialSections[sectionKey as keyof typeof initialSections]
  }, [activeTab, sections, initialSections])

  // Check if current section has changes (fields + toggle + tab-specific extras)
  const hasSectionChanges = useMemo(() => {
    if (!editingProduct || !editingProduct.id) return false
    let result =
      hasCurrentSectionFieldChanges ||
      hasCurrentSectionToggleChange ||
      hasCurrentSectionDirtyFields
    // Tab-specific extras
    if (activeTab === "details" && imageBase64 !== null) result = true
    if (activeTab === "stages" && hasReleasingStageChanges) result = true
    return result
  }, [
    editingProduct,
    hasCurrentSectionFieldChanges,
    hasCurrentSectionToggleChange,
    hasCurrentSectionDirtyFields,
    activeTab,
    imageBase64,
    hasReleasingStageChanges,
  ])

  // Generic handler to update any section
  const handleUpdateSection = async () => {
    if (!editingProduct || !editingProduct.id) {
      toast({
        title: "Error",
        description: "Cannot update section for a new product. Please save the product first.",
        variant: "destructive",
      })
      return
    }

    if (!initialFormValues) {
      toast({
        title: "Error",
        description: "Cannot update section. Form not initialized.",
        variant: "destructive",
      })
      return
    }

    try {
      clearValidationErrors()
      const formData = watch()

      const failSection = firstProductModalValidationFailure(formData as Record<string, unknown>, {
        sections: {
          impressions: sections.impressions,
          gumShade: sections.gumShade,
          teethShade: sections.teethShade,
          material: sections.material,
          addOns: sections.addOns,
          retention: sections.retention,
          grades: sections.grades,
          stages: sections.stages,
          variation: sections.variation,
        },
        enforceLabPricing,
        isSingleStage: formData.is_single_stage === "Yes",
        isSuperAdmin: userRole === "superadmin",
        masterGrades: masterGradesForValidation,
        jawPhotos,
      })
      setManualSlipRelationErrors(failSection?.allErrors ?? [])
      if (failSection) {
        toast({
          title: "Validation Error",
          description: failSection.errors[0].message,
          variant: "destructive",
        })
        setVisibleTabs((prev) => new Set([...prev, failSection.tabId]))
        setActiveTab(failSection.tabId)
        return
      }

      // Collect fields from ALL tabs so change-detection covers the whole form
      const allTabIds = ["details", "pricing", "variation", "grades", "stages", "impressions", "gumShade", "teethShade", "material", "addOns", "toothChartConfigurations", "visibility"]
      const allFields = allTabIds.flatMap(tabId => getSectionFields(tabId))

      // Create a subset of formData with all tab fields
      const sectionData: any = {}
      for (const field of allFields) {
        if (formData[field as keyof typeof formData] !== undefined) {
          sectionData[field] = formData[field as keyof typeof formData]
        }
      }

      // Create a subset of initialFormValues with all tab fields for comparison
      const initialSectionData: any = {}
      for (const field of allFields) {
        if (initialFormValues[field as keyof typeof initialFormValues] !== undefined) {
          initialSectionData[field] = initialFormValues[field as keyof typeof initialFormValues]
        }
      }

      // Diff is only used to decide whether to call the API (and for stage backfill); payload is full form
      const changes = calculateChanges(initialSectionData, sectionData)

      // Detect products whose Stages tab has grade prices typed in (e.g. Standard/Premium
      // columns) that never made it into stage_grade_details from the backend — this is the
      // "saved before the stage_grades payload fix existed" case. Force a save through even
      // when the form otherwise looks unchanged, so re-opening + hitting Save actually backfills it.
      // ponytail: one-time bridge for pre-fix products; safe to remove once all products are backfilled
      const needsStageGradesBackfill = (() => {
        const persistedStageGrades = (editingProduct as any)?.stage_grade_details
        if (Array.isArray(persistedStageGrades) && persistedStageGrades.length > 0) return false
        const stages = (formData.stages || []) as any[]
        return stages.some((stage) => {
          const gradePrices = stage?.grade_prices
          if (!gradePrices || typeof gradePrices !== "object") return false
          return Object.values(gradePrices).some((v) => v !== undefined && v !== null && v !== "")
        })
      })()

      // If no changes (including releasing stage changes, image, and section toggles), show message and return
      const hasImageChange = imageBase64 !== null && typeof imageBase64 === 'string' && imageBase64.startsWith('data:image/')
      if (
        Object.keys(changes).length === 0 &&
        !hasReleasingStageChanges &&
        !hasImageChange &&
        !hasSectionToggleChanges &&
        !sectionWasToggled &&
        !(needsStageGradesBackfill && activeTab === "stages")
      ) {
        toast({
          title: "No Changes",
          description: "No changes detected in this section.",
          variant: "default",
        })
        return
      }

      // Determine if customer_id will be in the final payload (needed for stage formatting)
      // This must be determined before processing stages
      const willHaveCustomerId = (formData.customer_id !== undefined &&
                                 formData.customer_id !== null) ||
                                 Boolean(resolveLibraryCustomerId(user) ?? getCustomerId(user))

      // Process array fields similar to onSubmit
      function ensureSequenceAndStatus(arr: any[], idKey: string) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => {
          const baseItem = {
            ...item,
            [idKey]: item[idKey],
            sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
            status: item.status || "Active",
          }
          
          if (idKey === 'grade_id') {
            return {
              ...baseItem,
              is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
              price: item.price !== undefined ? item.price : "",
              markup_percent: item.markup_percent,
              first_tooth_price: item.first_tooth_price,
              additional_tooth_price: item.additional_tooth_price,
              teeth_price_tiers: item.teeth_price_tiers,
            }
          }
          
          if (idKey === 'addon_id') {
            return {
              ...baseItem,
              is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
              price: item.price !== undefined ? item.price : "",
              quantity: item.quantity !== undefined ? item.quantity : "",
            }
          }
          
          if (idKey === 'stage_id') {
            const stageData: any = {
              ...baseItem,
              days: item.days !== undefined && item.days !== null && item.days !== "" ? item.days : undefined,
              is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
            }
            
            // When customer_id is present, backend expects 'price' field, not economy_price/standard_price
            // Convert economy_price or standard_price to price (similar to buildProductPayload)
            // Use the willHaveCustomerId variable from outer scope to determine formatting
            if (willHaveCustomerId) {
              let stagePrice: number | null = null
              
              // Check if grade-based pricing is used
              const hasGradeBasedPricing = formData.has_grade_based_pricing === "Yes"
              const hasSelectedGrades = formData.grades && formData.grades.length > 0
              
              if (hasGradeBasedPricing && hasSelectedGrades && item.grade_prices) {
                // For grade-based pricing, use default grade's price from grade_prices
                const defaultGrade = formData.grades.find((g: any) => g.is_default === "Yes")
                if (defaultGrade) {
                  const gradeId = defaultGrade.grade_id || defaultGrade.id
                  const gradePrice = item.grade_prices[gradeId] || item.grade_prices[gradeId?.toString()]
                  if (gradePrice !== undefined && gradePrice !== null && gradePrice !== "") {
                    const parsedPrice = parseFloat(gradePrice)
                    if (!isNaN(parsedPrice)) {
                      stagePrice = parsedPrice
                    }
                  }
                }
                // If no default grade price, try first grade
                if (stagePrice === null && formData.grades.length > 0) {
                  const firstGrade = formData.grades[0]
                  const gradeId = firstGrade.grade_id || firstGrade.id
                  const gradePrice = item.grade_prices[gradeId] || item.grade_prices[gradeId?.toString()]
                  if (gradePrice !== undefined && gradePrice !== null && gradePrice !== "") {
                    const parsedPrice = parseFloat(gradePrice)
                    if (!isNaN(parsedPrice)) {
                      stagePrice = parsedPrice
                    }
                  }
                }
              } else {
                // Use economy_price or standard_price (they should be the same for non-grade pricing)
                if (item.economy_price !== undefined && item.economy_price !== null && item.economy_price !== "") {
                  const parsedPrice = parseFloat(item.economy_price)
                  if (!isNaN(parsedPrice)) {
                    stagePrice = parsedPrice
                  }
                } else if (item.standard_price !== undefined && item.standard_price !== null && item.standard_price !== "") {
                  const parsedPrice = parseFloat(item.standard_price)
                  if (!isNaN(parsedPrice)) {
                    stagePrice = parsedPrice
                  }
                }
              }
              
              // Only include price if a valid positive value was found
              if (stagePrice !== null && !isNaN(stagePrice) && stagePrice > 0) {
                stageData.price = stagePrice
              }
              
              // Remove grade_prices from the payload - it should only be in stage_grades
              // The price field above already contains the calculated value
              // Don't include economy_price or standard_price when customer_id is present
            } else {
              // When no customer_id, include economy_price and standard_price
              stageData.economy_price = item.economy_price !== undefined ? item.economy_price : ""
              stageData.standard_price = item.standard_price !== undefined ? item.standard_price : ""
              stageData.grade_prices = item.grade_prices !== undefined ? item.grade_prices : {}
            }

            if (
              item.allocation_percent !== undefined &&
              item.allocation_percent !== null &&
              item.allocation_percent !== ""
            ) {
              const ap =
                typeof item.allocation_percent === "number"
                  ? item.allocation_percent
                  : parseFloat(String(item.allocation_percent))
              if (!isNaN(ap)) {
                stageData.allocation_percent = ap
              }
            }
            
            // Note: is_releasing_stage will be handled by releasingStageIds parameter
            // Don't set it here to avoid conflicts - let useProductMutations handle it
            return stageData
          }

          if (idKey === "gum_shade_id" || idKey === "teeth_shade_id") {
            return {
              [idKey]: item[idKey],
              sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
              status: item.status || "Active",
              is_preferred: item.is_preferred === "Yes" || item.is_preferred === true ? "Yes" : "No",
            }
          }
          
          return baseItem
        })
      }

      function ensureExtractions(arr: any[]) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => ({
          extraction_id: item.extraction_id ?? item.id,
          sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
          status: item.status || "Active",
          is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
          is_required: item.is_required === "Yes" || item.is_required === true ? "Yes" : "No",
          is_optional: item.is_optional === "Yes" || item.is_optional === true ? "Yes" : "No",
          min_teeth: item.min_teeth && item.min_teeth >= 1 ? item.min_teeth : undefined,
          max_teeth: item.max_teeth && item.max_teeth >= 1 ? item.max_teeth : undefined,
        })).filter(item => item.extraction_id)
      }

      function ensureOppositeExtractions(arr: any[]) {
        if (!Array.isArray(arr)) return []
        return arr.map((item, idx) => ({
          extraction_id: item.extraction_id ?? item.id,
          sequence: (item.sequence && item.sequence >= 1) ? item.sequence : idx + 1,
          status: item.status || "Active",
          is_default: item.is_default === "Yes" || item.is_default === true ? "Yes" : "No",
        })).filter(item => item.extraction_id)
      }

      // Always send the full form (all fields currently in the modal), not only dirty diffs
      const payload: any = { ...formData }
      delete payload.category_id

      // Preserve persisted Yes if form value was lost (undefined) during another-tab save
      const teethFromForm = formData.is_teeth_based_price
      const teethFromProduct = editingProduct?.is_teeth_based_price
      const teethOn =
        teethFromForm === "Yes" ||
        teethFromForm === true ||
        teethFromForm === "yes" ||
        ((teethFromForm === undefined || teethFromForm === null || teethFromForm === "") &&
          (teethFromProduct === "Yes" || teethFromProduct === true || teethFromProduct === "yes"))
      payload.is_teeth_based_price = teethOn ? "Yes" : "No"
      formData.is_teeth_based_price = payload.is_teeth_based_price
      payload.show_jaw_photo = (formData as any).show_jaw_photo === "Yes" ? "Yes" : "No"
      payload.opposite_impression = formData.request_opposing_extraction ? "Yes" : "No"

      // jaw_photos: only include slots that are new base64 uploads or explicit removals
      const jawPhotoPayload: Record<string, string | null> = {}
      let hasJawPhotoChange = false
      const existingJawFromApi = jawPhotosStateFromProduct(editingProduct ?? null)
      ;(["upper", "lower", "both"] as const).forEach((slot) => {
        const val = jawPhotos[slot]
        if (val && val.startsWith("data:image/")) {
          jawPhotoPayload[slot] = val
          hasJawPhotoChange = true
        } else if (val === null) {
          const existingUrl = existingJawFromApi[slot]
          if (existingUrl) {
            jawPhotoPayload[slot] = null
            hasJawPhotoChange = true
          }
        }
      })
      if (hasJawPhotoChange) {
        payload.jaw_photos = jawPhotoPayload
      } else {
        delete payload.jaw_photos
      }

      // Ensure customer_id is included in payload if present in formData or for lab library roles
      if (formData.customer_id !== undefined && formData.customer_id !== null) {
        payload.customer_id = formData.customer_id
      } else {
        const libraryCustomerId = resolveLibraryCustomerId(user) ?? getCustomerId(user)
        if (libraryCustomerId) {
          payload.customer_id = libraryCustomerId
        }
      }

      // Always include price in every section update — backend requires it when customer_id is present.
      // Try multiple sources to find a valid base price value.
      {
        const candidates = [
          formData.base_price,
          watchedBasePrice,
          editingProduct?.base_price,
          editingProduct?.price,
          apiPriceRef.current,
        ]
        console.log('💰 Price candidates (handleUpdateSection):', candidates.map((v, i) => `[${i}]=${JSON.stringify(v)}`))
        let resolvedPrice: number | undefined
        let resolvedBasePrice: any
        for (const val of candidates) {
          if (val === undefined || val === null || val === "") continue
          const num = typeof val === "string" ? parseFloat(String(val)) : Number(val)
          if (!isNaN(num) && num >= 0) {
            resolvedPrice = num
            resolvedBasePrice = val
            break
          }
        }
        if (resolvedPrice !== undefined) {
          payload.price = resolvedPrice
          payload.base_price = resolvedBasePrice
        } else {
          payload.price = 0
        }
        console.log('💰 Resolved price:', payload.price, 'base_price:', payload.base_price)
      }

      const arrayFields = [
        { key: 'grades', idKey: 'grade_id', processor: ensureSequenceAndStatus },
        { key: 'stages', idKey: 'stage_id', processor: ensureSequenceAndStatus },
        { key: 'impressions', idKey: 'impression_id', processor: ensureSequenceAndStatus },
        { key: 'gum_shades', idKey: 'gum_shade_id', processor: ensureSequenceAndStatus },
        { key: 'teeth_shades', idKey: 'teeth_shade_id', processor: ensureSequenceAndStatus },
        { key: 'materials', idKey: 'material_id', processor: ensureSequenceAndStatus },
        { key: 'retentions', idKey: 'retention_id', processor: ensureSequenceAndStatus },
        { key: 'addons', idKey: 'addon_id', processor: ensureSequenceAndStatus },
        { key: 'extractions', idKey: 'extraction_id', processor: ensureExtractions },
        { key: 'opposite_extractions', idKey: 'extraction_id', processor: ensureOppositeExtractions },
      ]

      if (formData.apply_same_status_to_opposing === true) {
        payload.opposite_extractions = []
      }

      arrayFields.forEach(({ key, idKey, processor }) => {
        if (key === 'opposite_extractions' && formData.apply_same_status_to_opposing === true) {
          payload.opposite_extractions = []
          return
        }

        const sourceFromForm = Array.isArray((formData as any)[key]) ? ((formData as any)[key] as any[]) : []

        if (key === 'stages') {
          const sortedStages = [...sourceFromForm].sort((a: any, b: any) => {
            const seqA = a.sequence ?? 0
            const seqB = b.sequence ?? 0
            return seqA - seqB
          })
          payload[key] = processor(sortedStages, idKey)
          return
        }

        if (processor === ensureExtractions) {
          payload[key] = ensureExtractions(sourceFromForm)
        } else if (processor === ensureOppositeExtractions) {
          payload[key] = ensureOppositeExtractions(sourceFromForm)
        } else {
          payload[key] = processor(sourceFromForm, idKey)
        }
      })

      payload.advance_fields = serializeAdvanceFieldsForApi(
        (formData.advance_fields || []) as Parameters<typeof serializeAdvanceFieldsForApi>[0],
      )

      // Include new image if user uploaded one
      if (imageBase64 && typeof imageBase64 === 'string' && imageBase64.startsWith('data:image/')) {
        payload.image = imageBase64
      }

      // Always include releasingStageIds since we now send all tab changes
      const releasingIds = releasingStageIds

      // Send every grade's price per stage, not just the default grade's — the
      // stage-price collapse above only carries one grade through `payload.stages[i].price`.
      // ponytail: mirrors the stage_grades builder in product-products-context.tsx buildProductPayload
      if (Array.isArray(payload.stages) && payload.stages.length > 0) {
        const stageGrades: Array<{ stage_id: any; grade_id: number; price: number; status: string }> = []
        for (const stage of payload.stages as any[]) {
          const gradePrices = stage?.grade_prices
          if (!gradePrices || typeof gradePrices !== "object") continue
          for (const [gradeIdStr, price] of Object.entries(gradePrices)) {
            if (price === undefined || price === null || price === "") continue
            const gradeId = Number(gradeIdStr)
            const priceValue = typeof price === "string" ? parseFloat(price) : Number(price)
            if (isNaN(gradeId) || isNaN(priceValue) || priceValue < 0) continue
            stageGrades.push({ stage_id: stage.stage_id, grade_id: gradeId, price: priceValue, status: "Active" })
          }
        }
        if (stageGrades.length > 0) {
          payload.stage_grades = stageGrades
        }
      }

      console.log('🔄 Update Mode: Sending full form fields', payload)

      // Debug logging for stages
      if (activeTab === "stages") {
        console.log('🔄 Updating stages - Full Debug:', {
          payload: JSON.stringify(payload, null, 2),
          payloadStages: payload.stages,
          releasingStageIds: releasingIds,
          currentStages: formData.stages,
          changes,
          hasCustomerId: payload.customer_id || formData.customer_id || Boolean(resolveLibraryCustomerId(user) ?? getCustomerId(user)),
          userRole: user?.role,
          userCustomers: user?.customers
        })
      }

      // Always include all has_* section flags in the update payload
      payload.has_stage = slipFlagToApi(sections.stages)
      payload.has_grade = slipFlagToApi(sections.grades)
      payload.has_gum_shade = slipFlagToApi(sections.gumShade)
      payload.has_teeth_shade = slipFlagToApi(sections.teethShade)
      payload.has_impression = slipFlagToApi(sections.impressions)
      payload.has_extraction = slipFlagToApi(sections.extractions)
      payload.has_retention = slipFlagToApi(sections.retention)
      payload.has_material = slipFlagToApi(sections.material)
      payload.has_addon = slipFlagToApi(sections.addOns)
      payload.has_advance_field = slipFlagToApi(sections.advanceField)

      const allocationErrorSection = validateStageAllocationPercents(payload.stages ?? formData.stages, {
        isTeethBased: formData.is_teeth_based_price === "Yes",
        isSuperAdmin: userRole === "superadmin",
      })
      if (allocationErrorSection) {
        toast({
          title: "Validation Error",
          description: allocationErrorSection,
          variant: "destructive",
        })
        return
      }

      finalizeLibraryProductApiPayload(payload as Record<string, unknown>, formData, {
        variation: sections.variation,
      })
      applyDefaultToothChartToPayload(payload as Record<string, unknown>, formData)

      // When section flags are false: send empty arrays so backend deletes relations
      if (!sections.stages) payload.stages = []
      if (!sections.extractions) {
        payload.extractions = []
        payload.opposite_extractions = []
        payload.hide_reference_teeth_selection = "No"
      }
      if (!sections.grades) payload.grades = []
      if (!sections.impressions) payload.impressions = []
      if (!sections.gumShade) payload.gum_shades = []
      if (!sections.teethShade) payload.teeth_shades = []
      if (!sections.material) payload.materials = []
      if (!sections.addOns) payload.addons = []
      payload.retentions = serializeRetentionsForProductApi(formData.retentions ?? [])
      payload.retention_options = serializeRetentionOptionsForApi(
        formData.retention_options ?? [],
        retentionOptionsCatalog.items,
      )
      if (Array.isArray(payload.stages)) {
        payload.stages = applyReleasingStageFlagsToStages(payload.stages, releasingIds)
      }

      // Use the updateProduct prop function
      try {
        const outcome = await updateProduct(editingProduct.id, payload, releasingIds)
        if (!outcome.success) {
          toast({
            title: "Error",
            description: "Failed to update product.",
            variant: "destructive",
          })
          return
        }

        let mergedPersistedTab: Record<string, unknown> | null = outcome.productSnapshot
        const rid =
          editingProduct?.id ??
          (outcome.productSnapshot?.id !== undefined && outcome.productSnapshot?.id !== null
            ? typeof outcome.productSnapshot.id === "number"
              ? outcome.productSnapshot.id
              : typeof outcome.productSnapshot.id === "string" &&
                  /^\d+$/.test(String(outcome.productSnapshot.id).trim())
                ? Number.parseInt(String(outcome.productSnapshot.id), 10)
                : null
            : null)
        if (typeof rid === "number" && Number.isFinite(rid) && getProductDetail) {
          const detail = await getProductDetail(rid)
          if (detail && typeof detail === "object") {
            mergedPersistedTab = detail as Record<string, unknown>
          }
        }
        if (mergedPersistedTab && onProductPersisted) {
          onProductPersisted(mergedPersistedTab)
        }

        // Sync baseline to the full form after a full-form save
        try {
          setInitialFormValues(structuredClone(formData) as ProductCreateForm)
        } catch {
          setInitialFormValues(JSON.parse(JSON.stringify(formData)) as ProductCreateForm)
        }
        // Keep section toggle baseline in sync after save (e.g. Main Product Fields / has_extraction)
        setInitialSections({ ...sections })
        setSectionWasToggled(false)

        toast({
          title: "Success",
          description: "Product updated successfully.",
          variant: "default",
        })
      } catch (updateError: any) {
        // Re-throw to be caught by outer catch block
        throw updateError
      }
    } catch (error: any) {
      console.error(`Failed to update ${activeTab}:`, error)
      
      // Check for redirect/network errors
      const errorMessage = error?.message || String(error)
      if (errorMessage.includes("redirect") || 
          errorMessage.includes("localhost") || 
          errorMessage.includes("ERR_SSL") ||
          errorMessage.includes("Failed to fetch")) {
        toast({
          title: "Server Configuration Error",
          description: "The API server is returning an invalid redirect. This is a server-side issue. Please try using the 'Save Product' button at the bottom of the form instead, or contact your administrator.",
          variant: "destructive",
          duration: 10000, // Show for 10 seconds
        })
        return
      }
      
      // Try multiple error shapes: error.errors, error.raw.errors, or error.raw.data (backend uses "data" key)
      const errorsSource = error?.errors || error?.raw?.errors || error?.raw?.data
      const backendErrors = flattenBackendErrors(errorsSource)

      // Also handle array-format errors (e.g. { image: ["msg"] } or top-level array)
      const arrayErrors: string[] = Array.isArray(errorsSource)
        ? errorsSource
        : Array.isArray(error?.raw?.errors)
          ? error.raw.errors
          : []

      if (backendErrors.length > 0) {
        setServerValidationErrors(backendErrors)
        toast({
          title: "Validation Error",
          description: backendErrors[0]?.message || `Failed to update ${activeTab}.`,
          variant: "destructive",
        })
      } else if (arrayErrors.length > 0) {
        toast({
          title: "Validation Error",
          description: arrayErrors[0],
          variant: "destructive",
        })
      } else {
        toast({
          title: "Error",
          description: error?.message || `Failed to update ${activeTab}. Please try using the 'Save Product' button instead.`,
          variant: "destructive",
        })
      }
    }
  }

  // Full save — not wired to <form onSubmit> so Enter / implicit submit cannot fire it; only explicit Save/Update buttons call this.
  const handleDirectSubmit = async () => {
    const formData = watch()
    
    // Pre-process the data to set base_price from default grade
    if (formData.has_grade_based_pricing === "Yes" && formData.grades && formData.grades.length > 0) {
      const defaultGrade = formData.grades.find((g: any) => g.is_default === "Yes")
      if (defaultGrade && defaultGrade.price) {
        formData.base_price = defaultGrade.price
      }
    }
    
    await onSubmit(formData)
  }



  return (
    <>
      <Dialog open={isOpen} onOpenChange={handleClose}>
        <DialogContent
          className={`p-0 gap-0 transition-all duration-300 ease-in-out flex flex-col ${
            isMaximized 
              ? "w-[95vw] h-[95vh] max-w-[95vw] max-h-[95vh]" 
              : "w-full max-w-[900px] h-[90vh] max-h-[90vh]"
          } bg-white`}
        >
          <DialogHeader className="px-6 py-4 flex flex-row items-center justify-between border-b bg-white sticky top-0 z-10 flex-shrink-0">
            <DialogTitle className="text-xl font-medium min-w-0 truncate pr-4">
              {editingProduct && editingProduct.id
                ? `${t("productModal.editProduct", "Edit Product")} - ${editingProduct.name || ""}`
                : editingProduct && !editingProduct.id
                ? `${t("productModal.copyProduct", "Copy Product")} - ${editingProduct.name || ""}`
                : [t("productModal.addProduct", "Add Product"), watchedName?.trim()].filter(Boolean).join(" - ")}
            </DialogTitle>
            <div className="flex items-center gap-2">
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={toggleMaximize} 
                className="h-8 w-8 hover:bg-gray-100"
                title={isMaximized ? "Minimize" : "Maximize"}
              >
                <Maximize2 className={`h-4 w-4 transition-transform ${isMaximized ? "rotate-180" : ""}`} />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={handleClose}
                className="h-8 w-8 hover:bg-gray-100"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </DialogHeader>
          {/* Loading Overlay for Update/Create operations */}
          <LoadingOverlay
            isLoading={isUpdating || isCreating}
            title={editingProduct && editingProduct.id
              ? t("productModal.updating", "Updating Product...")
              : t("productModal.saving", "Saving Product...")}
            message={editingProduct && editingProduct.id
              ? t("productModal.updatingMessage", "Please wait while we update your product.")
              : t("productModal.savingMessage", "Please wait while we save your product.")}
            zIndex={9999}
          />

          <form
            onSubmit={(e) => e.preventDefault()}
            onKeyDown={(e) => {
              // Prevent Enter key from submitting the form — only explicit Save/Update buttons
              if (e.key === "Enter" && (e.target as HTMLElement).tagName !== "TEXTAREA") {
                e.preventDefault()
              }
            }}
            className="flex flex-col flex-1 min-h-0 overflow-hidden"
          >
            <Tabs value={activeTab} onValueChange={setActiveTab} className="flex flex-col flex-1 min-h-0 overflow-hidden">
              {/* Tab Navigation - Show tabs progressively as user navigates */}
{visibleTabs.size > 0 && (
                <div className="border-b border-gray-200 bg-white flex-shrink-0">
                  <div className="flex">
                    {tabs.map((tab) => {
                      if (tab.id === "variation" && watchedIsTeethBased !== "Yes") return null
                      const isActive = activeTab === tab.id
                      const isVisible = visibleTabs.has(tab.id)
                      const isSectionOff = tab.sectionKey
                        ? sections[tab.sectionKey as keyof typeof sections] === false
                        : false
                      const hasTabErrors = tabHasValidationErrors(tab.id, validationErrors)
                      if (!isVisible) return null
                      return (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setActiveTab(tab.id)}
                          className={`
                            px-6 py-4 text-sm font-medium border-b-2 transition-colors relative flex items-center gap-1.5
                            ${isActive
                              ? "border-[#1162a8] text-[#1162a8]"
                              : isSectionOff
                                ? "border-transparent text-gray-400 hover:text-gray-500 cursor-pointer"
                                : "border-transparent text-gray-600 hover:text-gray-800 cursor-pointer"
                            }
                          `}
                        >
                          {tab.label}
                          {hasTabErrors ? (
                            <AlertCircle className="h-3.5 w-3.5 text-red-500" aria-label="Validation errors on this tab" />
                          ) : isSectionOff ? (
                            <EyeOff className="h-3.5 w-3.5 text-gray-400" />
                          ) : null}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )}

              <div className="overflow-y-auto flex-1 min-h-0">
                <TabsContent value="details" className="mt-0 p-6 focus-visible:outline-none">
                  <ProductDetailsSection
                    control={control}
                    register={register}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    currentParentDropdownCategories={currentParentDropdownCategories}
                    categoriesWithSubcategories={categoriesWithSubcategories}
                    editingSubcategoryName={editingProduct?.subcategory?.name}
                    editingProduct={editingProduct}
                    onImageChange={setImageBase64}
                    currentImageBase64={imageBase64}
                    userRole={userRole}
                    setValue={setValue}
                    onSave={editingProduct ? handleFormSubmit : undefined}
                    isSaving={isSubmitting || isUpdating || isCreating}
                    jawPhotos={jawPhotos}
                    onJawPhotoChange={handleJawPhotoChange}
                    mode="details"
                  />
                </TabsContent>

                <TabsContent value="pricing" className="mt-0 p-6 focus-visible:outline-none">
                  <ProductDetailsSection
                    control={control}
                    register={register}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    currentParentDropdownCategories={currentParentDropdownCategories}
                    categoriesWithSubcategories={categoriesWithSubcategories}
                    editingSubcategoryName={editingProduct?.subcategory?.name}
                    editingProduct={editingProduct}
                    onImageChange={setImageBase64}
                    currentImageBase64={imageBase64}
                    userRole={userRole}
                    setValue={setValue}
                    onSave={editingProduct ? handleFormSubmit : undefined}
                    isSaving={isSubmitting || isUpdating || isCreating}
                    jawPhotos={jawPhotos}
                    onJawPhotoChange={handleJawPhotoChange}
                    mode="pricing"
                  />
                </TabsContent>

                <TabsContent value="variation" className="mt-0 p-6 focus-visible:outline-none">
                  <VariationSection
                    control={control}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                  />
                </TabsContent>

                <TabsContent value="grades" className="mt-0 p-6 focus-visible:outline-none">
                  <GradesSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    grades={grades}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    handleGradeDefaultChange={handleGradeDefaultChange}
                    userRole={userRole}
                    customGradeNames={customGradeNames}
                    setCustomGradeNames={setCustomGradeNames}
                  />
                </TabsContent>

                <TabsContent value="stages" className="mt-0 p-6 focus-visible:outline-none">
                  <StagesSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    stages={stages}
                    grades={grades}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    releasingStageIds={releasingStageIds}
                    setReleasingStageIds={setReleasingStageIds}
                    draggedStageId={draggedStageId}
                    setDraggedStageId={setDraggedStageId}
                    handleStageToggle={handleStageToggle}
                    handleStageReorder={handleStageReorder}
                    userRole={userRole}
                    customGradeNames={customGradeNames}
                    isSingleStage={watchedIsSingleStage === "Yes"}
                  />
                </TabsContent>

                <TabsContent value="impressions" className="mt-0 p-6 focus-visible:outline-none">
                  <ImpressionsSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    impressions={impressions}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    customImpressionNames={customImpressionNames}
                    setCustomImpressionNames={setCustomImpressionNames}
                  />
                </TabsContent>

                <TabsContent value="gumShade" className="mt-0 p-6 focus-visible:outline-none">
                  <GumShadeSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    gumShadeBrands={
                      Array.isArray(gumShadeBrands)
                        ? gumShadeBrands
                        : gumShadeBrands?.data?.data || []
                    }
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    customGumShadeNames={customGumShadeNames}
                    setCustomGumShadeNames={setCustomGumShadeNames}
                    preferredAutoFill={gumPreferredAutoFill}
                  />
                </TabsContent>

                <TabsContent value="teethShade" className="mt-0 p-6 focus-visible:outline-none">
                  <TeethShadeSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    teethShadeBrands={
                      Array.isArray(teethShadeBrands)
                        ? teethShadeBrands
                        : teethShadeBrands?.data?.data || []
                    }
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    customTeethShadeNames={customTeethShadeNames}
                    setCustomTeethShadeNames={setCustomTeethShadeNames}
                    preferredAutoFill={teethPreferredAutoFill}
                  />
                </TabsContent>

                <TabsContent value="material" className="mt-0 p-6 focus-visible:outline-none">
                  <MaterialSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    materials={materials}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    customMaterialNames={customMaterialNames}
                    setCustomMaterialNames={setCustomMaterialNames}
                  />
                </TabsContent>

                <TabsContent value="addOns" className="mt-0 p-6 focus-visible:outline-none">
                  <AddOnsSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    addOns={addOns}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    userRole={userRole}
                  />
                </TabsContent>

                <TabsContent value="toothChartConfigurations" forceMount className="mt-0 p-6 focus-visible:outline-none data-[state=inactive]:hidden">
                  <ToothChartConfigurationsSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    retentions={retentions}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleToggleSelection={handleToggleSelection}
                    userRole={userRole}
                    catalogCustomerId={retentionOptionsCatalogCustomerId}
                    retentionOptionsCatalog={retentionOptionsCatalog}
                    onRequestRetentionOptionCreate={handleRequestRetentionOptionCreate}
                    allExtractions={allExtractions}
                    isExtractionsLoading={isExtractionsLoading}
                    apiOppositeExtractionCount={editingProduct?.opposite_extractions?.length ?? 0}
                    editingProductKey={editingProduct?.id ?? null}
                  />
                </TabsContent>

                <TabsContent value="advanceFields" className="mt-0 p-0 focus-visible:outline-none">
                  {advanceModeAllowed && <AdvanceFieldsSection
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    sectionHasErrors={sectionHasErrors}
                    listCustomerId={customerId}
                    onRequestAdvanceFieldEditor={handleRequestAdvanceFieldEditor}
                  />}
                </TabsContent>

                <TabsContent value="visibility" className="mt-0 p-6 focus-visible:outline-none">
                  <VisibilityManagementSection
                    control={control}
                    watch={watch}
                    setValue={setValue}
                    sections={sections}
                    toggleSection={toggleSection}
                    getValidationError={getValidationError}
                    sectionHasErrors={sectionHasErrors}
                    expandedSections={expandedSections}
                    toggleExpanded={toggleExpanded}
                    handleOfficeVisibilityChange={handleOfficeVisibilityChange}
                  />
                </TabsContent>
              </div>

              <div className="px-4 sm:px-6 py-3 sm:py-4 border-t bg-white flex-shrink-0 mt-auto">
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2 sm:gap-3">
                  <div className="flex items-center gap-2 order-2 sm:order-1">
                    {!isFirstTab && (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={handlePrevious}
                        className="border-gray-300 text-gray-700 hover:bg-gray-100 flex-1 sm:flex-none h-10"
                      >
                        <ChevronLeft className="h-4 w-4 mr-1" />
                        <span className="hidden sm:inline">Previous</span>
                        <span className="sm:hidden">Prev</span>
                      </Button>
                    )}
                    <Button
                      type="button"
                      variant="outline"
                      onClick={handleClose}
                      className="border-gray-300 text-gray-700 hover:bg-gray-100 flex-1 sm:flex-none h-10"
                    >
                      {t("productModal.cancel", "Cancel")}
                    </Button>
                  </div>

                  <div className="flex items-center gap-2 order-1 sm:order-2">
                    {isLastTab ? (
                      <>
                        {(hasSectionChanges || sectionWasToggled) && editingProduct?.id && (
                          <Button
                            type="button"
                            onClick={handleUpdateSection}
                            className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 h-10 w-full sm:w-auto sm:px-6 disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={isUpdating || isCreating}
                          >
                            {isUpdating ? "Updating..." : "Update"}
                          </Button>
                        )}
                        <Button
                          type="button"
                          className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 h-10 w-full sm:w-auto sm:px-8"
                          disabled={isSubmitting || isUpdating || isCreating}
                          onClick={() => void handleDirectSubmit()}
                        >
                          {isSubmitting || isUpdating || isCreating
                            ? editingProduct && editingProduct.id
                              ? t("productModal.updating", "Updating...")
                              : editingProduct && !editingProduct.id
                              ? t("productModal.copying", "Copying...")
                              : t("productModal.saving", "Saving...")
                            : editingProduct && editingProduct.id
                              ? t("productModal.updateProduct", "Update Product")
                              : editingProduct && !editingProduct.id
                              ? t("productModal.copyProduct", "Copy Product")
                              : t("productModal.saveProduct", "Save Product")}
                        </Button>
                      </>
                    ) : (
                      <>
                        {(hasSectionChanges || sectionWasToggled) && editingProduct?.id && (
                          <Button
                            type="button"
                            onClick={handleUpdateSection}
                            className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 h-10 w-full sm:w-auto sm:px-6 disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={isUpdating || isCreating}
                          >
                            {isUpdating ? "Updating..." : "Update"}
                          </Button>
                        )}
                        {(hasSectionChanges || sectionWasToggled) && editingProduct?.id && (
                          <Button
                            type="button"
                            className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 h-10 w-full sm:w-auto sm:px-8 disabled:opacity-50 disabled:cursor-not-allowed"
                            disabled={isSubmitting || isUpdating || isCreating}
                            onClick={() => void handleDirectSubmit()}
                          >
                            {isSubmitting || isUpdating || isCreating
                              ? t("productModal.updating", "Updating...")
                              : t("productModal.updateProduct", "Update Product")}
                          </Button>
                        )}
                        <Button
                          type="button"
                          onClick={handleNext}
                          className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 h-10 w-full sm:w-auto sm:px-8 disabled:opacity-50 disabled:cursor-not-allowed"
                          disabled={!isCurrentStepValid}
                        >
                          Next
                          <ChevronRight className="h-4 w-4 ml-1" />
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </div>
            </Tabs>
          </form>
          </DialogContent>
        </Dialog>
      <CreateRetentionOptionModal
        isOpen={retentionOptionCreateOpen}
        onClose={() => setRetentionOptionCreateOpen(false)}
        scopedCustomerId={retentionOptionModalScopedCustomerId}
        onSuccess={() => {
          void queryClient.invalidateQueries({
            queryKey: retentionOptionsCatalogQueryKey(retentionOptionCatalogScopeRef.current),
          })
        }}
      />
      <AddFieldModal
        isOpen={advanceFieldHost.open && advanceModeAllowed}
        onClose={() => setAdvanceFieldHost({ open: false })}
        isEditing={advanceFieldHost.open && advanceFieldHost.mode === "edit"}
        field={
          advanceFieldHost.open &&
          advanceFieldHost.mode === "edit" &&
          typeof advanceFieldHost.fieldId === "number"
            ? ({ id: advanceFieldHost.fieldId } as AdvanceField)
            : undefined
        }
        catalogCustomerId={
          advanceFieldHost.open ? advanceFieldHost.catalogCustomerId ?? undefined : undefined
        }
        onFieldPersisted={(field) => advanceFieldPersistRef.current(field)}
      />
      <DiscardChangesDialog
        isOpen={showDiscardDialog}
        type="product"
        onDiscard={handleDiscard}
        onKeepEditing={handleKeepEditing}
      />
    </>
  )
}
