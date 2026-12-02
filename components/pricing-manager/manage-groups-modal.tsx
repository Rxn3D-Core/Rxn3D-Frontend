"use client"

import { useEffect, useMemo, useState } from "react"
import { Loader2, Plus, Search, Trash2 } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { ConnectionCombobox } from "@/components/pricing-manager/connection-combobox"
import { MembershipPreviewModal, type MembershipAction } from "@/components/pricing-manager/membership-preview-modal"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { useGroupMembers, useGroupMutations, useGroups, usePricingDraft, usePricingReview, useRemoveDraftEntries, useSaveDraftEntries } from "@/hooks/use-pricing-manager"
import { useToast } from "@/hooks/use-toast"
import { scopeIdForApi } from "@/lib/pricing-manager/fields"
import type { PmDraftEntryInput } from "@/types/pricing-manager"
import { cn } from "@/lib/utils"

interface ManageGroupsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  canEdit: boolean
  /** Group preselected when the modal opens (the group currently being priced). */
  initialGroupId?: number | null
}

/**
 * Manage Groups: a side panel with the groups and New group, the selected group's members in the main
 * area. Create, rename and delete are immediate (and delete only works on an empty group). Add and remove
 * of members go through a preview and are staged in the draft, so they only apply when published.
 */
export function ManageGroupsModal({ open, onOpenChange, canEdit, initialGroupId = null }: ManageGroupsModalProps) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const groups = useGroups(open)
  const mutations = useGroupMutations()
  const draft = usePricingDraft(open)
  const review = usePricingReview(open)
  const save = useSaveDraftEntries()
  const remove = useRemoveDraftEntries()

  const [selectedId, setSelectedId] = useState<number | null>(initialGroupId)
  const [newName, setNewName] = useState("")
  const [creating, setCreating] = useState(false)
  const [renameText, setRenameText] = useState("")
  const [memberSearch, setMemberSearch] = useState("")
  const [memberQ, setMemberQ] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [action, setAction] = useState<MembershipAction | null>(null)

  const list = groups.data ?? []
  const selected = list.find((g) => g.id === selectedId) ?? null

  useEffect(() => {
    // Wait for the list to settle: a group just created is not in the old list yet.
    if (!open || groups.isFetching) return
    if (selectedId === null || !list.some((g) => g.id === selectedId)) setSelectedId(initialGroupId && list.some((g) => g.id === initialGroupId) ? initialGroupId : (list[0]?.id ?? null))
  }, [open, list, selectedId, initialGroupId, groups.isFetching])

  useEffect(() => {
    setRenameText(selected?.name ?? "")
    setConfirmDelete(false)
    setMessage(null)
    setMemberSearch("")
  }, [selected?.id, selected?.name])

  useEffect(() => {
    const id = setTimeout(() => setMemberQ(memberSearch.trim()), 250)
    return () => clearTimeout(id)
  }, [memberSearch])

  const members = useGroupMembers(selectedId, memberQ, open)

  // Pending joins and leaves of this group from the draft.
  const pending = useMemo(() => {
    const joins: Array<{ officeId: number; label: string; key: string }> = []
    const leaves = new Set<number>()
    for (const e of review.data?.entries ?? []) {
      if (e.kind !== "membership" || e.scope_type !== "group" || e.scope_id !== selectedId) continue
      const officeId = Number(e.field_key.replace("member:", ""))
      if (e.op === "join") joins.push({ officeId, label: e.label, key: e.field_key })
      if (e.op === "leave") leaves.add(officeId)
    }
    return { joins, leaves }
  }, [review.data, selectedId])

  const errorText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback)

  const submitCreate = () => {
    const name = newName.trim()
    if (!name) return
    setMessage(null)
    mutations.create.mutate(name, {
      onSuccess: (group) => {
        setNewName("")
        setCreating(false)
        setSelectedId(group.id)
      },
      onError: (e) => setMessage(errorText(e, t("pricingManager.groups.createFailed", "Could not create the group."))),
    })
  }

  const submitRename = () => {
    const name = renameText.trim()
    if (!selected || !name || name === selected.name) return
    setMessage(null)
    mutations.rename.mutate(
      { id: selected.id, name },
      { onError: (e) => setMessage(errorText(e, t("pricingManager.groups.renameFailed", "Could not rename the group."))) },
    )
  }

  const submitDelete = () => {
    if (!selected) return
    setMessage(null)
    mutations.remove.mutate(selected.id, {
      onSuccess: () => {
        setConfirmDelete(false)
        setSelectedId(null)
      },
      onError: (e) => {
        setConfirmDelete(false)
        setMessage(errorText(e, t("pricingManager.groups.deleteFailed", "Only an empty group can be deleted.")))
      },
    })
  }

  const confirmMembership = (a: MembershipAction, replaceKeys: string[]) => {
    const entries: PmDraftEntryInput[] = []
    if (a.mode === "join" && a.fromGroupId && a.fromGroupId !== a.groupId) {
      entries.push({ kind: "membership", scope_type: "group", scope_id: a.fromGroupId, field_key: `member:${a.officeId}`, op: "leave" })
    }
    entries.push({
      kind: "membership",
      scope_type: "group",
      scope_id: a.groupId,
      field_key: `member:${a.officeId}`,
      op: a.mode,
      ...(a.mode === "join" ? { payload: { replace_keys: replaceKeys } } : {}),
    })
    save.mutate(
      { entries, ifVersion: draft.data?.version },
      {
        onSuccess: () => {
          setAction(null)
          toast({
            title: t("pricingManager.membership.staged", "Added to the draft"),
            description: t("pricingManager.membership.stagedBody", "The group changes when you publish."),
          })
        },
        onError: (e) => toast({ title: t("pricingManager.draft.saveFailed", "Could not save the draft change"), description: errorText(e, ""), variant: "destructive" }),
      },
    )
  }

  const undoMembership = (officeId: number) => {
    if (selectedId === null) return
    remove.mutate([{ scope_type: "group", scope_id: scopeIdForApi({ type: "group", id: selectedId }), field_key: `member:${officeId}` }])
  }

  const memberRows = members.data ?? []
  const canDelete = !!selected && selected.member_count === 0 && pending.joins.length === 0

  return (
    <>
      <PmModal
        open={open}
        onOpenChange={onOpenChange}
        testId="pm-groups-modal"
        title={t("pricingManager.groups.title", "Manage Groups")}
        description={t("pricingManager.groups.description", "A group is a price template for offices. One office can be in one group.")}
        widthClass="max-w-5xl"
      >
        <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
          <aside aria-label={t("pricingManager.groups.list", "Groups")} className="flex flex-col gap-2" data-testid="pm-groups-side">
            {canEdit ? (
              creating ? (
                <form
                  className="flex flex-col gap-2 rounded-lg border-[1.5px] border-[#E0E0E0] p-3"
                  onSubmit={(e) => {
                    e.preventDefault()
                    submitCreate()
                  }}
                >
                  <label className="flex flex-col gap-1 text-base font-medium text-gray-800">
                    {t("pricingManager.groups.newName", "Group name")}
                    <input
                      autoFocus
                      value={newName}
                      onChange={(e) => setNewName(e.target.value)}
                      data-testid="pm-group-new-name"
                      maxLength={120}
                      className="h-11 rounded-lg border-[1.5px] border-[#E0E0E0] px-3 text-base focus:border-[#1162A8] focus:outline-none"
                    />
                  </label>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" className="h-11 text-base" disabled={!newName.trim() || mutations.create.isPending} data-testid="pm-group-create">
                      {t("pricingManager.groups.create", "Create group")}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" className="h-11 text-base" onClick={() => setCreating(false)}>
                      {t("pricingManager.common.cancel", "Cancel")}
                    </Button>
                  </div>
                </form>
              ) : (
                <Button type="button" variant="outline" className="h-11 justify-start text-base" onClick={() => setCreating(true)} data-testid="pm-group-new">
                  <Plus className="mr-2 h-5 w-5" aria-hidden="true" />
                  {t("pricingManager.groups.new", "New group")}
                </Button>
              )
            ) : null}
            {groups.isLoading ? (
              <div className="flex items-center gap-2 py-4 text-base text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t("pricingManager.groups.loading", "Loading groups...")}
              </div>
            ) : list.length === 0 ? (
              <p className="py-4 text-base text-gray-700" data-testid="pm-groups-empty">
                {t("pricingManager.groups.empty", "No groups yet.")}
              </p>
            ) : (
              <ul className="flex flex-col gap-1">
                {list.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      data-testid={`pm-group-item-${g.id}`}
                      aria-current={g.id === selectedId ? "true" : undefined}
                      onClick={() => setSelectedId(g.id)}
                      className={cn(
                        "flex min-h-[48px] w-full flex-col justify-center rounded-lg px-3 text-left text-base transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                        g.id === selectedId ? "bg-[#dfeefb] font-semibold text-[#1162A8]" : "text-gray-900 hover:bg-[#f0f7fd]",
                      )}
                    >
                      <span className="truncate">{g.name}</span>
                      <span className="text-base font-normal text-gray-600">
                        {t("pricingManager.groups.memberCount", "Members: {{count}}", { count: g.member_count })}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </aside>

          <section aria-label={t("pricingManager.groups.members", "Members")} className="flex min-w-0 flex-col gap-4" data-testid="pm-group-detail">
            {message ? (
              <p role="alert" className="rounded-lg bg-[#FDECEC] px-4 py-3 text-base text-[#9B0000]" data-testid="pm-group-message">
                {message}
              </p>
            ) : null}
            {!selected ? (
              <p className="text-base text-gray-700">{t("pricingManager.groups.pick", "Choose a group, or create one.")}</p>
            ) : (
              <>
                <div className="flex flex-col gap-3 lg:flex-row lg:items-end">
                  <label className="flex flex-1 flex-col gap-1 text-base font-medium text-gray-800">
                    {t("pricingManager.groups.name", "Group name")}
                    <input
                      value={renameText}
                      disabled={!canEdit}
                      maxLength={120}
                      onChange={(e) => setRenameText(e.target.value)}
                      onBlur={submitRename}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur()
                      }}
                      data-testid="pm-group-rename"
                      className="h-11 rounded-lg border-[1.5px] border-[#E0E0E0] px-3 text-base focus:border-[#1162A8] focus:outline-none disabled:bg-gray-50"
                    />
                  </label>
                  {canEdit ? (
                    confirmDelete ? (
                      <div className="flex items-center gap-2" data-testid="pm-group-delete-confirm">
                        <span className="text-base text-gray-800">{t("pricingManager.groups.deleteAsk", "Delete this group?")}</span>
                        <Button type="button" variant="destructive" className="h-11 text-base" onClick={submitDelete} disabled={mutations.remove.isPending} data-testid="pm-group-delete-yes">
                          {t("pricingManager.groups.deleteYes", "Delete")}
                        </Button>
                        <Button type="button" variant="secondary" className="h-11 text-base" onClick={() => setConfirmDelete(false)}>
                          {t("pricingManager.common.cancel", "Cancel")}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-11 text-base"
                        disabled={!canDelete}
                        title={canDelete ? undefined : t("pricingManager.groups.deleteBlocked", "Only an empty group can be deleted. Remove its members first.")}
                        onClick={() => setConfirmDelete(true)}
                        data-testid="pm-group-delete"
                      >
                        <Trash2 className="mr-2 h-5 w-5" aria-hidden="true" />
                        {t("pricingManager.groups.delete", "Delete group")}
                      </Button>
                    )
                  ) : null}
                </div>
                {canEdit && !canDelete && !confirmDelete ? (
                  <p className="text-base text-gray-600" data-testid="pm-group-delete-hint">
                    {t("pricingManager.groups.deleteBlocked", "Only an empty group can be deleted. Remove its members first.")}
                  </p>
                ) : null}

                {canEdit ? (
                  <ConnectionCombobox
                    value={null}
                    selectedName=""
                    label={t("pricingManager.groups.addOffice", "Add an office to this group")}
                    testId="pm-group-add"
                    excludeIds={memberRows.map((m) => m.office_id)}
                    onSelect={(c) =>
                      setAction({
                        mode: "join",
                        groupId: selected.id,
                        groupName: selected.name,
                        officeId: c.office_id,
                        officeName: c.name,
                        fromGroupId: c.group_id && c.group_id !== selected.id ? c.group_id : null,
                        fromGroupName: c.group_id && c.group_id !== selected.id ? c.group_name : null,
                      })
                    }
                  />
                ) : null}

                <label className="flex flex-col gap-1 text-base font-medium text-gray-800">
                  {t("pricingManager.groups.searchMembers", "Search members")}
                  <span className="relative">
                    <Search className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-gray-500" aria-hidden="true" />
                    <input
                      type="search"
                      value={memberSearch}
                      onChange={(e) => setMemberSearch(e.target.value)}
                      placeholder={t("pricingManager.groups.searchMembersPlaceholder", "Search by name")}
                      data-testid="pm-group-member-search"
                      className="h-11 w-full rounded-lg border-[1.5px] border-[#E0E0E0] pl-10 pr-3 text-base focus:border-[#1162A8] focus:outline-none"
                    />
                  </span>
                </label>

                <div className="overflow-x-auto rounded-lg border-[1.5px] border-[#E0E0E0]">
                  <table className="w-full min-w-[460px] text-base" data-testid="pm-group-members">
                    <thead>
                      <tr className="border-b border-[#E0E0E0] bg-gray-50 text-left">
                        <th className="px-4 py-2 font-semibold">{t("pricingManager.groups.member", "Member")}</th>
                        <th className="px-4 py-2 font-semibold">{t("pricingManager.groups.type", "Type")}</th>
                        <th className="px-4 py-2 font-semibold">{t("pricingManager.groups.ownPrices", "Own prices")}</th>
                        <th className="px-4 py-2"><span className="sr-only">{t("pricingManager.table.actions", "Actions")}</span></th>
                      </tr>
                    </thead>
                    <tbody>
                      {members.isLoading ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-4 text-gray-600">
                            {t("pricingManager.groups.loading", "Loading groups...")}
                          </td>
                        </tr>
                      ) : null}
                      {pending.joins.map((j) => (
                        <tr key={`join-${j.key}`} data-testid={`pm-group-pending-join-${j.officeId}`} className="border-b border-[#EEEEEE] bg-[#FFF8EC]">
                          <td className="px-4 py-2">{j.label}</td>
                          <td className="px-4 py-2">{t("pricingManager.groups.typeOffice", "Office")}</td>
                          <td className="px-4 py-2" colSpan={2}>
                            <span className="mr-3 rounded-full bg-[#FFF1D6] px-2.5 py-0.5 font-medium text-[#8A5200]">
                              {t("pricingManager.groups.pendingJoin", "Joins when published")}
                            </span>
                            {canEdit ? (
                              <button type="button" onClick={() => undoMembership(j.officeId)} data-testid={`pm-group-undo-${j.officeId}`} className="text-[#1162A8] underline-offset-2 hover:underline">
                                {t("pricingManager.price.undoDraft", "Undo")}
                              </button>
                            ) : null}
                          </td>
                        </tr>
                      ))}
                      {memberRows.map((m) => {
                        const leaving = pending.leaves.has(m.office_id)
                        return (
                          <tr key={m.office_id} data-testid={`pm-group-member-${m.office_id}`} className={cn("border-b border-[#EEEEEE] last:border-0", leaving && "bg-[#FFF8EC]")}>
                            <td className="px-4 py-2 font-medium text-gray-900">{m.name}</td>
                            <td className="px-4 py-2">{t("pricingManager.groups.typeOffice", "Office")}</td>
                            <td className="px-4 py-2 tabular-nums">{m.office_price_count}</td>
                            <td className="px-4 py-2 text-right">
                              {leaving ? (
                                <span className="inline-flex items-center gap-3">
                                  <span className="rounded-full bg-[#FFF1D6] px-2.5 py-0.5 font-medium text-[#8A5200]">{t("pricingManager.groups.pendingLeave", "Leaves when published")}</span>
                                  {canEdit ? (
                                    <button type="button" onClick={() => undoMembership(m.office_id)} data-testid={`pm-group-undo-${m.office_id}`} className="text-[#1162A8] underline-offset-2 hover:underline">
                                      {t("pricingManager.price.undoDraft", "Undo")}
                                    </button>
                                  ) : null}
                                </span>
                              ) : canEdit ? (
                                <Button
                                  type="button"
                                  variant="secondary"
                                  className="h-11 text-base"
                                  data-testid={`pm-group-remove-${m.office_id}`}
                                  onClick={() => setAction({ mode: "leave", groupId: selected.id, groupName: selected.name, officeId: m.office_id, officeName: m.name })}
                                >
                                  {t("pricingManager.groups.remove", "Remove")}
                                </Button>
                              ) : null}
                            </td>
                          </tr>
                        )
                      })}
                      {!members.isLoading && memberRows.length === 0 && pending.joins.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-4 py-4 text-gray-700" data-testid="pm-group-members-empty">
                            {memberQ
                              ? t("pricingManager.groups.noMemberMatch", "No members match your search.")
                              : t("pricingManager.groups.noMembers", "This group has no members yet.")}
                          </td>
                        </tr>
                      ) : null}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </section>
        </div>
      </PmModal>

      <MembershipPreviewModal action={action} onClose={() => setAction(null)} onConfirm={confirmMembership} saving={save.isPending} />
    </>
  )
}
