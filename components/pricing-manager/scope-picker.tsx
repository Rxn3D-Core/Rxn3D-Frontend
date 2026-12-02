"use client"

import { useTranslation } from "react-i18next"
import { Users } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ConnectionCombobox } from "@/components/pricing-manager/connection-combobox"
import { useGroups, useScopes } from "@/hooks/use-pricing-manager"
import type { PmScope } from "@/types/pricing-manager"

interface ScopePickerProps {
  scope: PmScope
  onPick: (scope: PmScope) => void
  onManageGroups: () => void
}

/**
 * The selector that goes with the scope tabs: an office search for Individual Connections (with the
 * office's group shown read-only beside it), a group list for Groups, and the Manage Groups button.
 */
export function ScopePicker({ scope, onPick, onManageGroups }: ScopePickerProps) {
  const { t } = useTranslation()
  const groups = useGroups(scope.type === "group")
  // The first page of connections names the chosen office (and its group) after a reload.
  const connections = useScopes({ type: "office" }, scope.type === "office" && scope.id !== null)
  const chosen = scope.type === "office" ? connections.data?.data.connections.find((c) => c.office_id === scope.id) : undefined

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-3 md:flex-row md:items-end" data-testid="pm-scope-picker">
      {scope.type === "office" ? (
        <>
          <ConnectionCombobox
            value={scope.id}
            selectedName={scope.id !== null ? (chosen?.name ?? t("pricingManager.connection.fallbackName", "Office {{id}}", { id: scope.id })) : ""}
            label={t("pricingManager.connection.label", "Connection")}
            onSelect={(c) => onPick({ type: "office", id: c.office_id })}
          />
          {scope.id !== null ? (
            <p className="min-h-[44px] self-end py-2 text-base text-gray-800" data-testid="pm-connection-group">
              {chosen?.group_name
                ? t("pricingManager.connection.inGroup", "Pricing group: {{name}}", { name: chosen.group_name })
                : t("pricingManager.connection.noGroup", "No group assigned")}
            </p>
          ) : null}
        </>
      ) : null}

      {scope.type === "group" ? (
        <label className="flex min-w-[260px] flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.groups.label", "Group")}
          <Select value={scope.id !== null ? String(scope.id) : undefined} onValueChange={(v) => onPick({ type: "group", id: Number(v) })}>
            <SelectTrigger data-testid="pm-group-select" className="h-11 text-base">
              <SelectValue placeholder={t("pricingManager.groups.choose", "Choose a group")} />
            </SelectTrigger>
            <SelectContent>
              {(groups.data ?? []).map((g) => (
                <SelectItem key={g.id} value={String(g.id)} className="text-base" data-testid={`pm-group-option-${g.id}`}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      ) : null}

      <Button type="button" variant="outline" className="h-11 text-base md:ml-auto" onClick={onManageGroups} data-testid="pm-manage-groups">
        <Users className="mr-2 h-5 w-5" aria-hidden="true" />
        {t("pricingManager.groups.title", "Manage Groups")}
      </Button>
    </div>
  )
}
