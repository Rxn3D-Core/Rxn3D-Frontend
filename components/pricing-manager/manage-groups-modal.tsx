"use client"

import { useEffect, useState } from "react"
import { Loader2, Plus, Search, Trash2, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { MembershipPreviewModal, type MembershipAction } from "@/components/pricing-manager/membership-preview-modal"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { useGroupMembers, useGroupMutations, useGroups, useMembershipMutations, useScopes } from "@/hooks/use-pricing-manager"
import { useToast } from "@/hooks/use-toast"
import { cn } from "@/lib/utils"

interface ManageGroupsModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  canEdit: boolean
  /** Group preselected when the modal opens (the group currently being priced). */
  initialGroupId?: number | null
}

/**
 * Manage Groups, as in the prototype: the groups on the left; for the chosen group its name, the available
 * connections (add) and its members (remove). Everything here applies at once, there is no draft: creating,
 * renaming and deleting a group, and adding or removing a connection (after the preview of what it changes).
 * The group's prices are different: they are edited in the Pricing Manager and go through the draft.
 */
export function ManageGroupsModal({ open, onOpenChange, canEdit, initialGroupId = null }: ManageGroupsModalProps) {
  const { t } = useTranslation()
  const { toast } = useToast()
  const groups = useGroups(open)
  const mutations = useGroupMutations()
  const membership = useMembershipMutations()

  const [selectedId, setSelectedId] = useState<number | null>(initialGroupId)
  const [newName, setNewName] = useState("")
  const [creating, setCreating] = useState(false)
  const [renameText, setRenameText] = useState("")
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [action, setAction] = useState<MembershipAction | null>(null)
  const [search, setSearch] = useState("")
  const [q, setQ] = useState("")
  const [type, setType] = useState("all")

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
  }, [selected?.id, selected?.name])

  useEffect(() => {
    const id = setTimeout(() => setQ(search.trim()), 250)
    return () => clearTimeout(id)
  }, [search])

  const members = useGroupMembers(selectedId, "", open)
  const memberRows = members.data ?? []
  const memberIds = new Set(memberRows.map((m) => m.office_id))
  const connections = useScopes({ q: q || undefined, type: "office" }, open && selectedId !== null)
  const available = (connections.data?.data.connections ?? []).filter((c) => !memberIds.has(c.office_id) && (type === "all" || c.type === type))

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
    mutations.rename.mutate({ id: selected.id, name }, { onError: (e) => setMessage(errorText(e, t("pricingManager.groups.renameFailed", "Could not rename the group."))) })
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

  // Applies at once. A failed call leaves the preview open with its message in a toast.
  const confirmMembership = (a: MembershipAction, replaceKeys: string[]) => {
    const done = (title: string) => {
      setAction(null)
      toast({ title })
    }
    const failed = (e: unknown) => toast({ title: t("pricingManager.membership.failed", "Could not change the group"), description: errorText(e, ""), variant: "destructive" })
    if (a.mode === "join") {
      membership.join.mutate(
        { groupId: a.groupId, officeId: a.officeId, replaceKeys },
        { onSuccess: () => done(t("pricingManager.membership.added", "{{office}} is now in {{group}}", { office: a.officeName, group: a.groupName })), onError: failed },
      )
    } else {
      membership.leave.mutate(
        { groupId: a.groupId, officeId: a.officeId },
        { onSuccess: () => done(t("pricingManager.membership.removed", "{{office}} was removed from {{group}}", { office: a.officeName, group: a.groupName })), onError: failed },
      )
    }
  }

  const canDelete = !!selected && selected.member_count === 0
  const th = "px-3 py-3 text-left font-semibold text-gray-900"
  const td = "px-3 py-3 align-middle"
  const typeChip = <span className="rounded bg-[#E3EFFA] px-2 py-0.5 text-[#1162A8]">{t("pricingManager.groups.typeOffice", "Office")}</span>

  return (
    <>
      <PmModal
        open={open}
        onOpenChange={onOpenChange}
        testId="pm-groups-modal"
        title={t("pricingManager.groups.title", "Manage Groups")}
        widthClass="max-w-6xl"
        footer={
          <Button type="button" variant="outline" className="text-base" onClick={() => onOpenChange(false)} data-testid="pm-groups-done">
            {t("pricingManager.groups.done", "Done")}
          </Button>
        }
      >
        <div className="grid min-h-[440px] gap-5 lg:grid-cols-[260px_1fr]">
          <aside aria-label={t("pricingManager.groups.list", "Groups")} className="flex flex-col gap-2 rounded-lg border border-gray-200 bg-[#F6F9FC] p-3" data-testid="pm-groups-side">
            <h3 className="px-1 pb-1 text-base font-semibold text-gray-900">{t("pricingManager.groups.sideTitle", "Pricing groups")}</h3>
            {groups.isLoading ? (
              <div className="flex items-center gap-2 py-4 text-base text-gray-600">
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                {t("pricingManager.groups.loading", "Loading groups...")}
              </div>
            ) : list.length === 0 ? (
              <p className="py-2 text-base text-gray-700" data-testid="pm-groups-empty">
                {t("pricingManager.groups.empty", "No groups yet.")}
              </p>
            ) : (
              <ul className="flex flex-1 flex-col gap-2">
                {list.map((g) => (
                  <li key={g.id}>
                    <button
                      type="button"
                      data-testid={`pm-group-item-${g.id}`}
                      aria-current={g.id === selectedId ? "true" : undefined}
                      onClick={() => setSelectedId(g.id)}
                      className={cn(
                        "flex min-h-[44px] w-full items-center justify-between gap-2 rounded-md border px-3 text-left text-base transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]",
                        g.id === selectedId ? "border-[#1162A8] bg-[#E3EFFA] font-semibold text-[#1162A8]" : "border-gray-200 bg-white text-gray-900 hover:bg-[#EAF3FB]",
                      )}
                    >
                      <span className="truncate">{g.name}</span>
                      <span className="rounded-full bg-[#DCEBFA] px-2 text-base font-semibold text-[#1162A8]" aria-label={t("pricingManager.groups.memberCount", "Members: {{count}}", { count: g.member_count })}>
                        {g.member_count}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {canEdit ? (
              creating ? (
                <form
                  className="mt-auto flex flex-col gap-2 rounded-md border border-gray-200 bg-white p-3"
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
                      className="h-9 rounded-md border border-gray-300 px-3 text-base focus:border-[#1162A8] focus:outline-none"
                    />
                  </label>
                  <div className="flex gap-2">
                    <Button type="submit" size="sm" className="h-9 text-base" disabled={!newName.trim() || mutations.create.isPending} data-testid="pm-group-create">
                      {t("pricingManager.groups.create", "Create group")}
                    </Button>
                    <Button type="button" size="sm" variant="secondary" className="h-9 text-base" onClick={() => setCreating(false)}>
                      {t("pricingManager.common.cancel", "Cancel")}
                    </Button>
                  </div>
                </form>
              ) : (
                <Button type="button" variant="outline" className="mt-auto h-10 border-[#1162A8] bg-white text-base font-semibold text-[#1162A8]" onClick={() => setCreating(true)} data-testid="pm-group-new">
                  <Plus className="mr-2 h-4 w-4" aria-hidden="true" />
                  {t("pricingManager.groups.new", "New group")}
                </Button>
              )
            ) : null}
          </aside>

          <section aria-label={t("pricingManager.groups.members", "Members")} className="flex min-w-0 flex-col gap-4" data-testid="pm-group-detail">
            {message ? (
              <p role="alert" className="rounded-md bg-[#FDECEC] px-4 py-3 text-base text-[#9B0000]" data-testid="pm-group-message">
                {message}
              </p>
            ) : null}
            {!selected ? (
              <p className="text-base text-gray-700">{t("pricingManager.groups.pick", "Choose a group, or create one.")}</p>
            ) : (
              <>
                <div className="flex flex-wrap items-end gap-3">
                  <label className="flex w-72 max-w-full flex-col gap-1 text-base font-semibold text-gray-900">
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
                      className="h-10 rounded-md border border-gray-300 px-3 text-base font-semibold focus:border-[#1162A8] focus:outline-none disabled:bg-gray-50"
                    />
                  </label>
                  {canEdit ? (
                    confirmDelete ? (
                      <div className="flex items-center gap-2" data-testid="pm-group-delete-confirm">
                        <span className="text-base text-gray-800">{t("pricingManager.groups.deleteAsk", "Delete this group?")}</span>
                        <Button type="button" variant="destructive" className="h-9 text-base" onClick={submitDelete} disabled={mutations.remove.isPending} data-testid="pm-group-delete-yes">
                          {t("pricingManager.groups.deleteYes", "Delete")}
                        </Button>
                        <Button type="button" variant="secondary" className="h-9 text-base" onClick={() => setConfirmDelete(false)}>
                          {t("pricingManager.common.cancel", "Cancel")}
                        </Button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        className="h-10 text-base"
                        disabled={!canDelete}
                        title={canDelete ? undefined : t("pricingManager.groups.deleteBlocked", "Only an empty group can be deleted. Remove its members first.")}
                        onClick={() => setConfirmDelete(true)}
                        data-testid="pm-group-delete"
                      >
                        <Trash2 className="mr-2 h-4 w-4" aria-hidden="true" />
                        {t("pricingManager.groups.delete", "Delete group")}
                      </Button>
                    )
                  ) : null}
                </div>

                <div className="grid min-w-0 gap-4 xl:grid-cols-2">
                  {/* Available connections */}
                  <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white" data-testid="pm-group-available">
                    <div className="flex flex-col gap-3 p-4">
                      <h3 className="text-base font-semibold text-gray-900">{t("pricingManager.groups.available", "Available connections")}</h3>
                      <div className="flex gap-2">
                        <span className="relative flex-1">
                          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" aria-hidden="true" />
                          <input
                            type="search"
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            placeholder={t("pricingManager.groups.searchConnections", "Search connections...")}
                            aria-label={t("pricingManager.groups.searchConnections", "Search connections...")}
                            data-testid="pm-group-add"
                            className="h-10 w-full rounded-md border border-gray-300 pl-9 pr-3 text-base focus:border-[#1162A8] focus:outline-none"
                          />
                        </span>
                        <select
                          value={type}
                          onChange={(e) => setType(e.target.value)}
                          aria-label={t("pricingManager.groups.type", "Type")}
                          className="h-10 rounded-md border border-gray-300 bg-white px-2 text-base"
                        >
                          <option value="all">{t("pricingManager.groups.all", "All")}</option>
                          <option value="office">{t("pricingManager.groups.typeOffice", "Office")}</option>
                        </select>
                      </div>
                    </div>
                    <div className="max-h-[360px] overflow-y-auto border-t border-gray-200">
                      <table className="w-full text-base">
                        <thead className="sticky top-0">
                          <tr className="border-b border-gray-200 bg-[#F2F2F2]">
                            <th className={th}>{t("pricingManager.groups.connection", "Connection")}</th>
                            <th className={th}>{t("pricingManager.groups.type", "Type")}</th>
                            <th className={th}>{t("pricingManager.groups.currentGroup", "Current group")}</th>
                            <th className={th}>
                              <span className="sr-only">{t("pricingManager.table.actions", "Action")}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {connections.isLoading ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-4 text-gray-600">
                                {t("pricingManager.groups.loading", "Loading...")}
                              </td>
                            </tr>
                          ) : available.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-4 text-gray-700">
                                {t("pricingManager.groups.noAvailable", "No connections to add.")}
                              </td>
                            </tr>
                          ) : (
                            available.map((c) => (
                              <tr key={c.office_id} className="border-b border-[#EDEEF0] hover:bg-[#EAF3FB]" data-testid={`pm-group-available-${c.office_id}`}>
                                <td className={`${td} text-gray-900`}>{c.name}</td>
                                <td className={td}>{typeChip}</td>
                                <td className={`${td} text-gray-600`}>{c.group_name ?? t("pricingManager.groups.noGroup", "No group")}</td>
                                <td className={`${td} text-right`}>
                                  {canEdit ? (
                                    <button
                                      type="button"
                                      aria-label={t("pricingManager.groups.addTo", "Add {{office}} to {{group}}", { office: c.name, group: selected.name })}
                                      data-testid={`pm-group-add-${c.office_id}`}
                                      onClick={() =>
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
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-xl font-semibold text-[#1162A8] hover:bg-[#DCEBFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                                    >
                                      +
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  {/* Members */}
                  <div className="flex min-w-0 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white">
                    <div className="flex items-center gap-2 p-4">
                      <h3 className="text-base font-semibold text-gray-900">{selected.name}</h3>
                      <span className="rounded-full bg-[#DCEBFA] px-2 text-base font-semibold text-[#1162A8]">{memberRows.length}</span>
                    </div>
                    <div className="max-h-[360px] overflow-y-auto border-t border-gray-200">
                      <table className="w-full text-base" data-testid="pm-group-members">
                        <thead className="sticky top-0">
                          <tr className="border-b border-gray-200 bg-[#F2F2F2]">
                            <th className={th}>{t("pricingManager.groups.connection", "Connection")}</th>
                            <th className={th}>{t("pricingManager.groups.type", "Type")}</th>
                            <th className={th}>{t("pricingManager.groups.exceptions", "Exceptions")}</th>
                            <th className={th}>
                              <span className="sr-only">{t("pricingManager.table.actions", "Action")}</span>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {members.isLoading ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-4 text-gray-600">
                                {t("pricingManager.groups.loading", "Loading...")}
                              </td>
                            </tr>
                          ) : memberRows.length === 0 ? (
                            <tr>
                              <td colSpan={4} className="px-4 py-4 text-gray-700" data-testid="pm-group-members-empty">
                                {t("pricingManager.groups.noMembers", "This group has no members yet.")}
                              </td>
                            </tr>
                          ) : (
                            memberRows.map((m) => (
                              <tr key={m.office_id} data-testid={`pm-group-member-${m.office_id}`} className="border-b border-[#EDEEF0] hover:bg-[#EAF3FB]">
                                <td className={`${td} text-gray-900`}>{m.name}</td>
                                <td className={td}>{typeChip}</td>
                                <td className={`${td} text-gray-600 tabular-nums`}>
                                  {t("pricingManager.groups.exceptionCount", "{{count}} exceptions", { count: m.office_price_count })}
                                </td>
                                <td className={`${td} text-right`}>
                                  {canEdit ? (
                                    <button
                                      type="button"
                                      aria-label={t("pricingManager.groups.removeFrom", "Remove {{office}} from {{group}}", { office: m.name, group: selected.name })}
                                      data-testid={`pm-group-remove-${m.office_id}`}
                                      onClick={() => setAction({ mode: "leave", groupId: selected.id, groupName: selected.name, officeId: m.office_id, officeName: m.name })}
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#1162A8] hover:bg-[#DCEBFA] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
                                    >
                                      <X className="h-4 w-4" aria-hidden="true" />
                                    </button>
                                  ) : null}
                                </td>
                              </tr>
                            ))
                          )}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </div>
              </>
            )}
          </section>
        </div>
      </PmModal>

      <MembershipPreviewModal action={action} onClose={() => setAction(null)} onConfirm={confirmMembership} saving={membership.join.isPending || membership.leave.isPending} />
    </>
  )
}
