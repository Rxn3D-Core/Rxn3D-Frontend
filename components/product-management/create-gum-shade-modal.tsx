"use client"

import type { DeactivateGuard } from "@/hooks/use-item-usage-guard"
import { turnedOffShades } from "@/lib/product-library/item-usage"
import { useState, useEffect, useMemo, useRef } from "react"
import { X, ChevronDown, Trash2, Info, Plus } from "lucide-react"
import { Dialog, DialogContent, DialogHeader } from "@/components/ui/dialog"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { FloatingLabelInput } from "@/components/ui/floating-label-input"
import { Switch } from "@/components/ui/switch"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { DiscardChangesDialog } from "@/components/product-management/discard-changes-dialog"
import { useGumShades, type GumShade, type GumShadePayload } from "@/contexts/product-gum-shade-context"
import { DialogTitle } from "@radix-ui/react-dialog"
import { AddCustomShadePanel } from "@/components/product-management/add-custom-shade-panel"
import { useToast } from "@/hooks/use-toast"

const HEX_COLOR_PATTERN = /^#[0-9A-Fa-f]{6}$/

interface FormShade extends Omit<GumShade, "id" | "created_at" | "updated_at"> {
  id?: number
  enabled: boolean
  color_code_top?: string
  color_code_middle?: string
  color_code_bottom?: string
}

function toOptionalHexColor(value?: string | null): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) return undefined
  return HEX_COLOR_PATTERN.test(trimmed) ? trimmed : undefined
}

function isPersistedShadeId(id?: number): id is number {
  return typeof id === "number" && id > 0 && id < 1_000_000_000
}

function mapGumShadeToForm(shade: GumShade & { enabled?: boolean }): FormShade {
  return {
    id: shade.id,
    name: shade.name,
    sequence: shade.sequence,
    status: shade.status,
    enabled: shade.enabled ?? shade.status === "Active",
    color_code_top: shade.color_code_top ?? "",
    color_code_middle: shade.color_code_middle ?? "",
    color_code_bottom: shade.color_code_bottom ?? "",
  }
}

function CompactGumColorField({
  value,
  defaultHex,
  onChange,
  disabled,
}: {
  value?: string
  defaultHex: string
  onChange: (hex: string) => void
  disabled?: boolean
}) {
  if (disabled) {
    return <span className="text-xs text-gray-400">—</span>
  }
  const pickerValue = toOptionalHexColor(value) || defaultHex
  return (
    <div className="flex items-center justify-center gap-1.5">
      <input
        type="color"
        value={pickerValue}
        onChange={(e) => onChange(e.target.value.toUpperCase())}
        className="h-7 w-7 shrink-0 cursor-pointer rounded border border-gray-200 bg-white p-0.5"
        aria-label="Pick color"
      />
      <Input
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        placeholder={defaultHex}
        className="h-8 w-[5.5rem] px-2 font-mono text-xs"
        maxLength={7}
      />
    </div>
  )
}

function buildGumShadePayload(shade: FormShade): GumShadePayload {
  const status = shade.enabled ? "Active" : "Inactive"
  const payload: GumShadePayload = {
    name: shade.name,
    sequence: shade.sequence,
    status,
  }
  if (isPersistedShadeId(shade.id)) {
    payload.id = shade.id
  }
  const top = toOptionalHexColor(shade.color_code_top)
  const middle = toOptionalHexColor(shade.color_code_middle)
  const bottom = toOptionalHexColor(shade.color_code_bottom)
  if (top) payload.color_code_top = top
  if (middle) payload.color_code_middle = middle
  if (bottom) payload.color_code_bottom = bottom
  return payload
}

interface CreateGumShadeModalProps {
  isOpen: boolean
  onClose: () => void
  onChanges: (hasChanges: boolean) => void
  editingGumShade?: any
  isCopying?: boolean // Flag to indicate if we're copying a gum shade
  /** RXN-157: called instead of saving when an edit sets the item Inactive */
  onDeactivate?: DeactivateGuard
  isCheckingUsage?: boolean
}

interface FormData {
  name: string
  systemName: string
  sequence: string
  status: "Active" | "Inactive"
  shades: FormShade[]
}

const defaultFormData: FormData = {
  name: "",
  systemName: "",
  sequence: "1",
  status: "Active",
  shades: [],
}

type NewCustomShadeDraft = {
  name: string
  enabled: boolean
  color_code_top: string
  color_code_middle: string
  color_code_bottom: string
}

const defaultNewCustomShade: NewCustomShadeDraft = {
  name: "",
  enabled: true,
  color_code_top: "#FFB6C1",
  color_code_middle: "#FF69B4",
  color_code_bottom: "#C71585",
}

function isValidHexColor(value: string): boolean {
  return HEX_COLOR_PATTERN.test(value.trim())
}

export function CreateGumShadeModal({ isOpen, onClose, onChanges, editingGumShade, isCopying = false, onDeactivate, isCheckingUsage = false }: CreateGumShadeModalProps) {
  const {
    availableShades,
    isAvailableShadesLoading,
    fetchAvailableShades,
    fetchShadesForBrand,
    createGumShadeBrand,
    updateGumShadeBrand,
    createCustomGumShade,
    gumShadeBrands,
    isLoading,
  } = useGumShades()
  const { toast } = useToast()

  const [gumShadeDetailsEnabled, setGumShadeDetailsEnabled] = useState(true)
  const [formData, setFormData] = useState<FormData>(defaultFormData)
  const [newCustomShade, setNewCustomShade] = useState<NewCustomShadeDraft>(defaultNewCustomShade)
  const [isCreatingCustomShade, setIsCreatingCustomShade] = useState(false)
  const canPersistCustomShadeToApi = Boolean(editingGumShade?.id && !isCopying)
  const [listOfShadesOpen, setListOfShadesOpen] = useState(true)
  const [showAddShadeForm, setShowAddShadeForm] = useState(false)
  const [linkToProductsOpen, setLinkToProductsOpen] = useState(false)
  const [linkToExistingGroupOpen, setLinkToExistingGroupOpen] = useState(false)
  const [visibilityManagementOpen, setVisibilityManagementOpen] = useState(false)

  // Discard dialog state
  const [showDiscardDialog, setShowDiscardDialog] = useState(false)
  const [hasChanges, setHasChanges] = useState(false)
  const hasFetchedShades = useRef(false)

  // Track changes
  useEffect(() => {
    const hasFormChanges =
      formData.name.trim() !== "" ||
      formData.systemName.trim() !== "" ||
      formData.sequence !== "1" ||
      formData.status !== "Active" ||
      formData.shades.length > 0

    setHasChanges(hasFormChanges)
    onChanges(hasFormChanges)
  }, [formData, onChanges])

  // Reset form when modal opens or editingGumShade changes
  useEffect(() => {
    if (isOpen) {
      if (isCopying && editingGumShade) {
        // Copying: use the provided editingGumShade data directly (no API call needed)
        setFormData({
          name: editingGumShade.name || "",
          systemName: editingGumShade.system_name || "",
          sequence: editingGumShade.sequence?.toString() || "1",
          status: editingGumShade.status || "Active",
          shades: (editingGumShade.shades || []).map((shade: GumShade) => mapGumShadeToForm(shade)),
        })
      } else if (editingGumShade && !isCopying) {
        // Editing: use the provided editingGumShade data
        setFormData({
          name: editingGumShade.name || "",
          systemName: editingGumShade.system_name || "",
          sequence: editingGumShade.sequence?.toString() || "1",
          status: editingGumShade.status || "Active",
          shades: (editingGumShade.shades || []).map((shade: GumShade) => mapGumShadeToForm(shade)),
        })
      } else {
        // New gum shade: reset form
        setFormData(defaultFormData)
      }
      setNewCustomShade(defaultNewCustomShade)
      setGumShadeDetailsEnabled(true)
      setListOfShadesOpen(true)
      setShowAddShadeForm(false)
      setLinkToProductsOpen(false)
      setLinkToExistingGroupOpen(false)
      setVisibilityManagementOpen(false)
      setHasChanges(false)
    } else {
      hasFetchedShades.current = false
    }
  }, [isOpen, editingGumShade, isCopying])

  // Fetch shades when modal opens
  // - Editing: fetch only the specific brand's shades
  // - Copying/New: fetch all available shades
  useEffect(() => {
    if (!isOpen) {
      hasFetchedShades.current = false
      return
    }

    if (hasFetchedShades.current) return
    hasFetchedShades.current = true

    if (editingGumShade?.id && !isCopying) {
      fetchShadesForBrand(editingGumShade.id)
    } else {
      fetchAvailableShades()
    }
  }, [isOpen, editingGumShade?.id, isCopying, fetchShadesForBrand, fetchAvailableShades])

  // Handle input changes
  const handleInputChange = (field: keyof FormData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }))
  }

  const handleStatusChange = (status: "Active" | "Inactive") => {
    setFormData((prev) => ({ ...prev, status }))
  }

  const matchesFormShade = (
    formShade: FormShade,
    shade: { id?: number; name: string },
  ) => {
    if (isPersistedShadeId(formShade.id) && isPersistedShadeId(shade.id)) {
      return formShade.id === shade.id
    }
    return formShade.name === shade.name
  }

  const resolveGumShadeColors = (shadeId: number | undefined, shadeName: string) => {
    const fromBrand = editingGumShade?.shades?.find(
      (s: GumShade) => (shadeId != null && s.id === shadeId) || s.name === shadeName,
    )
    const fromAvailable = availableShades.find(
      (s) => (shadeId != null && s.id === shadeId) || s.name === shadeName,
    )
    const source = fromBrand ?? fromAvailable
    return {
      color_code_top: source?.color_code_top ?? "",
      color_code_middle: source?.color_code_middle ?? "",
      color_code_bottom: source?.color_code_bottom ?? "",
    }
  }

  const updateShadeColor = (
    shadeId: number | undefined,
    shadeName: string,
    field: "color_code_top" | "color_code_middle" | "color_code_bottom",
    value: string,
  ) => {
    setFormData((prev) => ({
      ...prev,
      shades: prev.shades.map((s) =>
        matchesFormShade(s, { id: shadeId, name: shadeName }) ? { ...s, [field]: value } : s,
      ),
    }))
  }

  const updateShadeName = (shadeId: number | undefined, currentName: string, nextName: string) => {
    setFormData((prev) => ({
      ...prev,
      shades: prev.shades.map((s) =>
        matchesFormShade(s, { id: shadeId, name: currentName }) ? { ...s, name: nextName } : s,
      ),
    }))
  }

  // Filter shades based on selected system
  const filteredShades = useMemo(() => {
    // If systemName is not set, show all available shades
    if (!formData.systemName.trim()) {
      return availableShades
    }

    // Find the brand that matches the selected system_name
    const matchingBrand = gumShadeBrands.find(
      (brand) => brand.system_name === formData.systemName.trim()
    )

    // If we found a matching brand, return its shades
    if (matchingBrand && matchingBrand.shades) {
      return matchingBrand.shades
    }

    // If no matching brand found (new system or system name doesn't exist yet), show all shades
    // This allows users to select shades for a new system
    return availableShades
  }, [formData.systemName, availableShades, gumShadeBrands])

  const isEditPersistMode = Boolean(editingGumShade && !isCopying)

  const shadesForTable = useMemo(() => {
    if (isEditPersistMode) {
      return formData.shades
    }
    const fromCatalog = filteredShades
    const extras = formData.shades.filter(
      (shade) =>
        !fromCatalog.some(
          (as) =>
            (isPersistedShadeId(shade.id) && as.id === shade.id) || as.name === shade.name,
        ),
    )
    return [...fromCatalog, ...extras]
  }, [isEditPersistMode, formData.shades, filteredShades])

  const setGumShadeActive = (shade: { id?: number; name: string; sequence: number; status: string }, active: boolean) => {
    const catalogShade =
      filteredShades.find((s) => (shade.id != null && s.id === shade.id) || s.name === shade.name) ||
      availableShades.find((s) => (shade.id != null && s.id === shade.id) || s.name === shade.name) ||
      formData.shades.find((s) => matchesFormShade(s, shade))

    if (!catalogShade && !isEditPersistMode) return

    setFormData((prev) => {
      const existing = prev.shades.find((s) => matchesFormShade(s, shade))

      if (isEditPersistMode && existing) {
        return {
          ...prev,
          shades: prev.shades.map((s) =>
            matchesFormShade(s, shade)
              ? { ...s, enabled: active, status: active ? "Active" : "Inactive" }
              : s,
          ),
        }
      }

      if (active) {
        if (existing) {
          return {
            ...prev,
            shades: prev.shades.map((s) =>
              matchesFormShade(s, shade) ? { ...s, enabled: true, status: "Active" } : s,
            ),
          }
        }
        const source = catalogShade ?? shade
        return {
          ...prev,
          shades: [
            ...prev.shades,
            {
              ...mapGumShadeToForm({
                ...(source as GumShade),
                id: typeof source.id === "number" ? source.id : undefined,
                name: source.name,
                sequence: source.sequence,
                status: "Active",
                enabled: true,
              } as GumShade & { enabled?: boolean }),
              ...resolveGumShadeColors(
                typeof source.id === "number" ? source.id : undefined,
                source.name,
              ),
            },
          ],
        }
      }

      return {
        ...prev,
        shades: prev.shades.filter((s) => !matchesFormShade(s, shade)),
      }
    })
  }

  // Remove shade from form (persists as soft-delete on brand update when editing)
  const removeShadeFromForm = (shade: { id?: number; name: string }) => {
    setFormData((prev) => ({
      ...prev,
      shades: prev.shades.filter((s) => !matchesFormShade(s, shade)),
    }))
  }

  const nextCustomShadeSequence = () => {
    const sequences = [
      ...formData.shades.map((s) => s.sequence),
      ...(editingGumShade?.shades?.map((s: GumShade) => s.sequence) ?? []),
    ]
    return (sequences.length ? Math.max(...sequences) : 0) + 1
  }

  const isNewCustomShadeValid =
    newCustomShade.name.trim() !== "" &&
    isValidHexColor(newCustomShade.color_code_top) &&
    isValidHexColor(newCustomShade.color_code_middle) &&
    isValidHexColor(newCustomShade.color_code_bottom)

  const linkCustomShadeToForm = (shade: FormShade) => {
    setFormData((prev) => {
      if (prev.shades.some((s) => s.name.toLowerCase() === shade.name.toLowerCase())) {
        return {
          ...prev,
          shades: prev.shades.map((s) =>
            s.name.toLowerCase() === shade.name.toLowerCase() ? { ...s, ...shade } : s,
          ),
        }
      }
      return { ...prev, shades: [...prev.shades, shade] }
    })
  }

  const handleAddCustomShade = async () => {
    const trimmedName = newCustomShade.name.trim()
    if (!trimmedName) {
      toast({
        title: "Validation",
        description: "Shade name is required.",
        variant: "destructive",
      })
      return
    }
    if (
      !isValidHexColor(newCustomShade.color_code_top) ||
      !isValidHexColor(newCustomShade.color_code_middle) ||
      !isValidHexColor(newCustomShade.color_code_bottom)
    ) {
      toast({
        title: "Validation",
        description: "Top, middle, and bottom colors must be valid hex values (e.g. #FF69B4).",
        variant: "destructive",
      })
      return
    }

    const status = newCustomShade.enabled ? "Active" : "Inactive"
    const colors = {
      color_code_top: newCustomShade.color_code_top.trim().toUpperCase(),
      color_code_middle: newCustomShade.color_code_middle.trim().toUpperCase(),
      color_code_bottom: newCustomShade.color_code_bottom.trim().toUpperCase(),
    }
    const sequence = nextCustomShadeSequence()

    if (canPersistCustomShadeToApi && editingGumShade?.id) {
      setIsCreatingCustomShade(true)
      const created = await createCustomGumShade({
        brand_id: editingGumShade.id,
        name: trimmedName,
        sequence,
        status,
        ...colors,
      })

      if (created) {
        await fetchShadesForBrand(editingGumShade.id)
        linkCustomShadeToForm(
          mapGumShadeToForm({
            ...created,
            ...colors,
            status,
            enabled: status === "Active",
          }),
        )
        setNewCustomShade(defaultNewCustomShade)
        toast({
          title: "Shade added",
          description: `"${trimmedName}" was saved and linked to this brand.`,
        })
      }
      setIsCreatingCustomShade(false)
      return
    }

    linkCustomShadeToForm({
      name: trimmedName,
      sequence,
      status,
      enabled: newCustomShade.enabled,
      ...colors,
    })
    setNewCustomShade(defaultNewCustomShade)
    toast({
      title: "Shade added to form",
      description: canPersistCustomShadeToApi
        ? "Shade linked to this brand."
        : "Save the gum shade brand to persist this shade to the library.",
    })
  }

  // Handle close with discard check
  const handleAttemptClose = () => {
    // A pending usage check would otherwise save after the user closed the window
    if (isCheckingUsage) return
    if (hasChanges) {
      setShowDiscardDialog(true)
    } else {
      onClose()
    }
  }

  // Handle actual discard
  const handleActualDiscard = () => {
    setShowDiscardDialog(false)
    setFormData(defaultFormData)
    setHasChanges(false)
    onClose()
  }

  // Handle keep editing
  const handleKeepEditing = () => {
    setShowDiscardDialog(false)
  }

  // Handle save (create or update)
  const handleSave = async () => {
    if (
      !formData.name.trim() ||
      !formData.shades.some((s) => s.enabled) ||
      formData.shades.some((s) => !s.name.trim())
    ) {
      toast({
        title: "Validation",
        description: "Brand name is required, every shade needs a name, and at least one shade must be active.",
        variant: "destructive",
      })
      return
    }

    const isDeactivating = editingGumShade?.status !== "Inactive" && formData.status === "Inactive"
    if (onDeactivate && editingGumShade?.id && !isCopying && isDeactivating) {
      const name = [formData.name, formData.systemName].filter(Boolean).join(" - ")
      await onDeactivate({ id: editingGumShade.id, name }, saveBrand)
      return
    }
    if (onDeactivate && editingGumShade?.id && !isCopying) {
      const before = (editingGumShade.shades || []).map(mapGumShadeToForm)
      const off = turnedOffShades(before, formData.shades)
      if (off.length > 0) {
        const name = off.length === 1 ? `${off[0].name} shade` : ""
        await onDeactivate({ id: editingGumShade.id, name, shadeIds: off.map((s) => s.id) }, saveBrand)
        return
      }
    }
    await saveBrand()
  }

  const saveBrand = async (): Promise<boolean> => {
    const payload = {
      name: formData.name.trim(),
      system_name: formData.systemName.trim(), // always use system_name for API
      sequence: Number.parseInt(formData.sequence) || 1,
      status: formData.status,
      shades: formData.shades.map((shade, index) => {
        const built = buildGumShadePayload({
          ...shade,
          name: shade.name.trim(),
          sequence: shade.sequence || index + 1,
        })
        if (!editingGumShade || isCopying) {
          delete built.id
        }
        return built
      }),
    }

    let success = false
    // If copying, always create a new gum shade (not update)
    if (editingGumShade && !isCopying) {
      // Always send system_name, not systemName
      success = await updateGumShadeBrand(editingGumShade.id, payload)
    } else {
      // Create new gum shade (either new or copy)
      success = await createGumShadeBrand(payload)
    }

    if (success) {
      setFormData(defaultFormData)
      setNewCustomShade(defaultNewCustomShade)
      setGumShadeDetailsEnabled(true)
      setListOfShadesOpen(true)
      setShowAddShadeForm(false)
      setLinkToProductsOpen(false)
      setLinkToExistingGroupOpen(false)
      setVisibilityManagementOpen(false)
      setHasChanges(false)
      onClose()
    }
    return success
  }

  const isShadeActive = (shade: { id?: number; name: string }) => {
    const formShade = formData.shades.find((s) => matchesFormShade(s, shade))
    return formShade?.enabled ?? false
  }

  return (
    <>
      <Dialog open={isOpen} onOpenChange={handleAttemptClose}>
        <DialogContent className="p-0 gap-0 w-[95vw] max-w-[min(1200px,95vw)] max-h-[95vh] flex flex-col overflow-hidden bg-white rounded-md">
          <DialogHeader className="flex flex-row items-center justify-between px-4 sm:px-6 py-3 sm:py-4 border-b flex-shrink-0">
            <DialogTitle className="text-lg sm:text-xl font-bold">
              {isCopying ? "Copy Gum Shade System" : editingGumShade ? "Edit Gum Shade System" : "Create Gum Shade System"}
            </DialogTitle>
            <Button variant="ghost" size="icon" onClick={handleAttemptClose} className="h-8 w-8">
              <X className="h-5 w-5" />
            </Button>
          </DialogHeader>

          <div className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-4 sm:space-y-6 min-h-0">
            {/* Gum Shade Details Section */}
            <div className="flex items-center gap-2">
              <span className="font-medium">Gum Shade Details</span>
              <Info className="h-4 w-4 text-gray-400" />
              <Switch
                checked={gumShadeDetailsEnabled}
                onCheckedChange={setGumShadeDetailsEnabled}
                className="data-[state=checked]:bg-[#1162a8]"
              />
            </div>

            {gumShadeDetailsEnabled && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FloatingLabelInput
                    label="Gum Shade Brand Name"
                    value={formData.name}
                    onChange={(e) => handleInputChange("name", e.target.value)}
                    validationState={formData.name.trim() ? "valid" : "default"}
                  />
                  <FloatingLabelInput
                    label="Gum Shade System Name"
                    value={formData.systemName}
                    onChange={(e) => handleInputChange("systemName", e.target.value)}
                    validationState={formData.systemName.trim() ? "valid" : "default"}
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <FloatingLabelInput
                    label="Sequence"
                    type="number"
                    value={formData.sequence}
                    onChange={(e) => handleInputChange("sequence", e.target.value)}
                    validationState={formData.sequence.trim() ? "valid" : "default"}
                  />
                  <Select value={formData.status} onValueChange={handleStatusChange}>
                    <SelectTrigger className="h-10 sm:h-12">
                      <SelectValue placeholder="Select status" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="Active">Active</SelectItem>
                      <SelectItem value="Inactive">Inactive</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}

            {/* List of Shades Section */}
            <Collapsible open={listOfShadesOpen} onOpenChange={setListOfShadesOpen}>
              <div className="flex items-center justify-between gap-3 border-t border-b py-3">
                <CollapsibleTrigger className="flex items-center gap-2 min-w-0 flex-1 text-left py-1">
                  <span className="font-medium">List of Shades</span>
                  <Info className="h-4 w-4 text-gray-400 shrink-0" />
                  <ChevronDown
                    className={`h-5 w-5 ml-auto shrink-0 transition-transform ${listOfShadesOpen ? "rotate-180" : ""}`}
                  />
                </CollapsibleTrigger>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setListOfShadesOpen(true)
                    setShowAddShadeForm((prev) => !prev)
                  }}
                  className="shrink-0 bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110"
                >
                  <Plus className="h-4 w-4 mr-1.5" />
                  {showAddShadeForm ? "Hide form" : "Add shade"}
                </Button>
              </div>
              <CollapsibleContent className="pt-4">
                {showAddShadeForm && (
                  <AddCustomShadePanel
                    className="mb-4"
                    idPrefix="new-gum-shade"
                    name={newCustomShade.name}
                    onNameChange={(value) =>
                      setNewCustomShade((prev) => ({ ...prev, name: value }))
                    }
                    namePlaceholder="e.g. G-Custom"
                    enabled={newCustomShade.enabled}
                    onEnabledChange={(checked) =>
                      setNewCustomShade((prev) => ({ ...prev, enabled: checked }))
                    }
                    persistHint={
                      canPersistCustomShadeToApi
                        ? "Saves to the library immediately and links the shade to this brand."
                        : "Adds the shade to this form; save the brand to persist it to the library."
                    }
                    colorFields={[
                      {
                        id: "new-gum-shade-top",
                        label: "Top",
                        value: newCustomShade.color_code_top,
                        defaultHex: "#FFB6C1",
                        onChange: (color) =>
                          setNewCustomShade((prev) => ({ ...prev, color_code_top: color })),
                      },
                      {
                        id: "new-gum-shade-middle",
                        label: "Middle",
                        value: newCustomShade.color_code_middle,
                        defaultHex: "#FF69B4",
                        onChange: (color) =>
                          setNewCustomShade((prev) => ({ ...prev, color_code_middle: color })),
                      },
                      {
                        id: "new-gum-shade-bottom",
                        label: "Bottom",
                        value: newCustomShade.color_code_bottom,
                        defaultHex: "#C71585",
                        onChange: (color) =>
                          setNewCustomShade((prev) => ({ ...prev, color_code_bottom: color })),
                      },
                    ]}
                    onAdd={handleAddCustomShade}
                    isValid={isNewCustomShadeValid}
                    isSubmitting={isCreatingCustomShade}
                  />
                )}

                {isAvailableShadesLoading ? (
                  <div className="text-center py-4">Loading available shades...</div>
                ) : (
                  <div className="border rounded-md overflow-x-auto mb-4">
                    <Table className="min-w-[1020px]">
                      <TableHeader>
                        <TableRow className="bg-gray-50">
                          <TableHead className="text-center min-w-[140px] sticky left-0 z-10 bg-gray-50">
                            Shade
                          </TableHead>
                          <TableHead className="text-center w-[88px]">Status</TableHead>
                          <TableHead className="text-center min-w-[140px]">Top</TableHead>
                          <TableHead className="text-center min-w-[140px]">Middle</TableHead>
                          <TableHead className="text-center min-w-[140px]">Bottom</TableHead>
                          <TableHead className="w-12 text-center">Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {shadesForTable.length > 0 ? (
                          shadesForTable.map((shade) => {
                            const formShade = isEditPersistMode
                              ? (shade as FormShade)
                              : formData.shades.find((s) =>
                                  matchesFormShade(s, {
                                    id: typeof shade.id === "number" ? shade.id : undefined,
                                    name: shade.name,
                                  }),
                                )
                            const displayName = formShade?.name ?? shade.name
                            const shadeId =
                              typeof shade.id === "number"
                                ? shade.id
                                : typeof formShade?.id === "number"
                                  ? formShade.id
                                  : undefined
                            const active = isEditPersistMode
                              ? Boolean(formShade?.enabled)
                              : isShadeActive({ id: shadeId, name: displayName })
                            const rowKey =
                              shadeId != null
                                ? `gum-shade-${shadeId}`
                                : `gum-shade-${shade.name}-${shade.sequence}`

                            return (
                              <TableRow key={rowKey}>
                                <TableCell className="text-center sticky left-0 z-[1] bg-white">
                                  <Input
                                    value={displayName}
                                    onChange={(e) =>
                                      updateShadeName(shadeId, formShade?.name ?? shade.name, e.target.value)
                                    }
                                    disabled={!isEditPersistMode && !formShade}
                                    className="h-8 w-[8.5rem] px-2 text-sm font-medium mx-auto"
                                    aria-label="Shade name"
                                  />
                                </TableCell>
                                <TableCell className="text-center">
                                  <Switch
                                    checked={active}
                                    onCheckedChange={(checked) =>
                                      setGumShadeActive(
                                        {
                                          id: shadeId,
                                          name: displayName,
                                          sequence: shade.sequence,
                                          status: shade.status,
                                        },
                                        checked,
                                      )
                                    }
                                    className="data-[state=checked]:bg-[#1162a8]"
                                  />
                                </TableCell>
                                <TableCell className="align-middle">
                                  <CompactGumColorField
                                    value={formShade?.color_code_top}
                                    defaultHex="#FFB6C1"
                                    disabled={!active}
                                    onChange={(color) =>
                                      updateShadeColor(shadeId, displayName, "color_code_top", color)
                                    }
                                  />
                                </TableCell>
                                <TableCell className="align-middle">
                                  <CompactGumColorField
                                    value={formShade?.color_code_middle}
                                    defaultHex="#FF69B4"
                                    disabled={!active}
                                    onChange={(color) =>
                                      updateShadeColor(shadeId, displayName, "color_code_middle", color)
                                    }
                                  />
                                </TableCell>
                                <TableCell className="align-middle">
                                  <CompactGumColorField
                                    value={formShade?.color_code_bottom}
                                    defaultHex="#C71585"
                                    disabled={!active}
                                    onChange={(color) =>
                                      updateShadeColor(shadeId, displayName, "color_code_bottom", color)
                                    }
                                  />
                                </TableCell>
                                <TableCell className="text-center">
                                  {(isEditPersistMode || active) && (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      onClick={() =>
                                        removeShadeFromForm({ id: shadeId, name: displayName })
                                      }
                                      className="h-8 w-8 text-red-500 hover:text-red-600 hover:bg-red-50"
                                      aria-label={`Delete shade ${displayName}`}
                                    >
                                      <Trash2 className="h-4 w-4" />
                                    </Button>
                                  )}
                                </TableCell>
                              </TableRow>
                            )
                          })
                        ) : (
                          <TableRow>
                            <TableCell colSpan={6} className="text-center text-gray-500 py-4">
                              No shades available. Click &quot;Add shade&quot; above to get started.
                            </TableCell>
                          </TableRow>
                        )}
                      </TableBody>
                    </Table>
                  </div>
                )}
              </CollapsibleContent>
            </Collapsible>
          </div>

          {/* Footer with action buttons */}
          <div className="px-4 sm:px-6 py-3 sm:py-4 flex flex-col sm:flex-row justify-end gap-2 sm:gap-3 border-t flex-shrink-0 bg-white">
            <Button 
              variant="destructive" 
              onClick={handleAttemptClose} 
              className="bg-red-600 hover:bg-red-700 w-full sm:w-auto"
            >
              Cancel
            </Button>
            <Button 
              onClick={handleSave} 
              className="bg-[linear-gradient(256.66deg,#2AA6DE_0%,#82298D_50%,#C9539F_100%)] hover:brightness-110 w-full sm:w-auto" 
              disabled={
                isCheckingUsage ||
                !formData.name.trim() ||
                !formData.shades.some((s) => s.enabled) ||
                formData.shades.some((s) => !s.name.trim())
              }
            >
              {isCheckingUsage ? "Checking products..." : isLoading ? (isCopying ? "Copying..." : editingGumShade ? "Updating..." : "Creating...") : (isCopying ? "Copy Gum Shade" : editingGumShade ? "Update Gum Shade" : "Save Gum Shade")}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Discard Changes Dialog */}
      <DiscardChangesDialog
        isOpen={showDiscardDialog}
        type="gum-shade"
        onDiscard={handleActualDiscard}
        onKeepEditing={handleKeepEditing}
      />
    </>
  )
}
