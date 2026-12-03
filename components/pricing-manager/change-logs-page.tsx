"use client"

import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, Loader2, ShieldAlert } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Button } from "@/components/ui/button"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { PmModal } from "@/components/pricing-manager/pm-modal"
import { useAuth } from "@/contexts/auth-context"
import { useChangeLogs, useLocateChangeLog, usePricingSection, useScopes } from "@/hooks/use-pricing-manager"
import { pricingManagerAccess } from "@/lib/pricing-manager/access"
import { amountText } from "@/lib/pricing-manager/format"
import { PRICING_MANAGER_PATH, pricingManagerHref } from "@/lib/pricing-manager/sections"
import { strategyLabel } from "@/lib/pricing-manager/teeth-method"
import { formatInstant } from "@/lib/timezone"
import { useViewerTimeZone } from "@/lib/timezone/use-viewer-time-zone"
import { isPricingManagerDisabled, isPricingManagerForbidden } from "@/services/pricing-manager-service"
import type { PmChangeLog, PmChangeLogQuery, PmLocateResult, PmScopeType } from "@/types/pricing-manager"

const ALL = "__all__"
const inputClass =
  "h-9 rounded-lg border border-gray-200 bg-white px-3 text-base focus:border-[#1162A8] focus:outline-none focus:shadow-[0_0_0_4px_rgba(17,98,168,0.15)]"

/** `lab`, `group:3` or `office:20` from the scope filter. */
function parseScopeFilter(value: string): Pick<PmChangeLogQuery, "scope_type" | "scope_id"> {
  if (value === ALL) return {}
  if (value === "lab") return { scope_type: "lab", scope_id: 0 }
  const [type, id] = value.split(":")
  return { scope_type: type as PmScopeType, scope_id: Number(id) }
}

/**
 * Price Change Logs: the audit record of published changes (author, scope, field, old and new price,
 * publication and effective time, offices applied and skipped). "Jump to change" opens the row and
 * highlights it, or shows the saved snapshot when the row no longer exists. No export.
 */
export function ChangeLogsPage() {
  const { t } = useTranslation()
  const router = useRouter()
  const timeZone = useViewerTimeZone()
  const { isSuperadmin, isActingAsLabAdmin, hasPermission, isLoading: authLoading } = useAuth()
  const access = pricingManagerAccess({ fullAccess: isSuperadmin || isActingAsLabAdmin, hasPermission })

  const [scopeFilter, setScopeFilter] = useState(ALL)
  const [productId, setProductId] = useState(ALL)
  const [authorId, setAuthorId] = useState(ALL)
  const [from, setFrom] = useState("")
  const [to, setTo] = useState("")
  const [textInput, setTextInput] = useState("")
  const [text, setText] = useState("")
  const [page, setPage] = useState(1)
  const [snapshot, setSnapshot] = useState<PmChangeLog | null>(null)
  const [jumpError, setJumpError] = useState<string | null>(null)

  useEffect(() => {
    const id = setTimeout(() => {
      setText(textInput.trim())
      setPage(1)
    }, 300)
    return () => clearTimeout(id)
  }, [textInput])

  const query: PmChangeLogQuery = {
    ...parseScopeFilter(scopeFilter),
    ...(productId !== ALL ? { product_id: Number(productId) } : {}),
    ...(authorId !== ALL ? { author_id: Number(authorId) } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(text ? { q: text } : {}),
    page,
  }
  const logs = useChangeLogs(query, access !== "none")
  const locate = useLocateChangeLog()
  const scopes = useScopes({}, access !== "none")
  const products = usePricingSection("products", { scope: { type: "lab", id: null }, per_page: 100 }, access !== "none")

  // There is no authors list endpoint: remember the authors seen in results so the filter can offer them.
  const [authors, setAuthors] = useState<Map<number, string>>(new Map())
  useEffect(() => {
    if (!logs.data) return
    setAuthors((prev) => {
      const next = new Map(prev)
      for (const r of logs.data.data) if (r.author_id) next.set(r.author_id, r.author_name)
      return next.size === prev.size ? prev : next
    })
  }, [logs.data])

  const rows = logs.data?.data ?? []
  const pagination = logs.data?.pagination
  const filtered = scopeFilter !== ALL || productId !== ALL || authorId !== ALL || !!from || !!to || !!text

  const productOptions = useMemo(() => (products.data?.data ?? []).map((r) => ({ id: r.record.id, name: r.record.name })), [products.data])

  const jump = (row: PmChangeLog) => {
    setJumpError(null)
    locate.mutate(row.id, {
      onSuccess: (result: PmLocateResult) => {
        if (result.fallback) {
          setSnapshot(result.snapshot ?? row)
          return
        }
        router.push(
          pricingManagerHref(result.section, {
            scope: result.scope_type === "lab" ? null : result.scope_type,
            scope_id: result.scope_type === "lab" ? null : result.scope_id,
            highlight: result.record_id,
            hl_tab: result.tab,
            hl_page: result.page,
          }),
        )
      },
      // A locate failure still has the saved row: show it instead of an empty error.
      onError: () => setSnapshot(row),
    })
  }

  if (authLoading) {
    return (
      <div className="flex min-h-[40vh] items-center justify-center gap-2 text-base text-gray-600">
        <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
        {t("pricingManager.loading", "Loading...")}
      </div>
    )
  }
  if (access === "none" || isPricingManagerForbidden(logs.error)) {
    return (
      <div data-testid="pm-access-denied" role="alert" className="flex min-h-[40vh] flex-col items-center justify-center gap-3 p-6 text-center">
        <ShieldAlert className="h-10 w-10 text-[#CF0202]" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-gray-900">{t("pricingManager.accessDenied.title", "Access denied")}</h1>
        <p className="max-w-md text-base text-gray-700">{t("pricingManager.accessDenied.body", "You need Product Management access to use the Pricing Manager.")}</p>
      </div>
    )
  }

  const scopeLabel = (r: PmChangeLog) =>
    r.scope_type === "lab" ? t("pricingManager.scope.labDefault", "Lab Default") : r.scope_name
  // A teeth pricing method row (RXN-178) has no amounts: old and new are the methods in old_json / new_json.
  const isMethod = (r: PmChangeLog) => r.change_type === "method"
  const oldText = (r: PmChangeLog) => (isMethod(r) ? strategyLabel(t, r.old_json?.strategy) : amountText(t, r.old))
  const newText = (r: PmChangeLog) => (isMethod(r) ? strategyLabel(t, r.new_json?.strategy) : amountText(t, r.new))

  return (
    <main className="flex h-full min-w-0 flex-col gap-4 overflow-y-auto bg-white pb-4 [&>*]:shrink-0 [&>*:not(header)]:mx-6" data-testid="pm-change-logs-page">
      <header className="flex flex-col gap-2 border-b border-gray-200 bg-gray-50/50 px-6 py-4">
        <Link
          href={PRICING_MANAGER_PATH}
          data-testid="pm-logs-back"
          className="inline-flex min-h-[36px] w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          {t("pricingManager.logs.back", "Back to Pricing Manager")}
        </Link>
        <h1 className="text-xl font-semibold text-gray-900">{t("pricingManager.logs.title", "Price Change Logs")}</h1>
        <p className="text-base text-gray-500">
          {t("pricingManager.logs.subtitle", "Every published price change, newest first. Times are shown in the lab's time zone.")}
        </p>
      </header>

      <section aria-label={t("pricingManager.logs.filters", "Filters")} className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:items-end" data-testid="pm-logs-filters">
        <label className="flex min-w-[220px] flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.logs.scope", "Scope")}
          <Select value={scopeFilter} onValueChange={(v) => { setScopeFilter(v); setPage(1) }}>
            <SelectTrigger data-testid="pm-logs-scope" className="h-9 text-base"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL} className="text-base">{t("pricingManager.logs.allScopes", "All scopes")}</SelectItem>
              <SelectItem value="lab" className="text-base">{t("pricingManager.scope.labDefault", "Lab Default")}</SelectItem>
              {(scopes.data?.data.groups ?? []).map((g) => (
                <SelectItem key={`g${g.id}`} value={`group:${g.id}`} className="text-base">{t("pricingManager.logs.groupOption", "Group: {{name}}", { name: g.name })}</SelectItem>
              ))}
              {(scopes.data?.data.connections ?? []).map((c) => (
                <SelectItem key={`o${c.office_id}`} value={`office:${c.office_id}`} className="text-base">{c.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="flex min-w-[220px] flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.logs.product", "Product")}
          <Select value={productId} onValueChange={(v) => { setProductId(v); setPage(1) }}>
            <SelectTrigger data-testid="pm-logs-product" className="h-9 text-base"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL} className="text-base">{t("pricingManager.logs.allProducts", "All products")}</SelectItem>
              {productOptions.map((p) => (
                <SelectItem key={p.id} value={String(p.id)} className="text-base">{p.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="flex min-w-[200px] flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.logs.author", "Author")}
          <Select value={authorId} onValueChange={(v) => { setAuthorId(v); setPage(1) }}>
            <SelectTrigger data-testid="pm-logs-author" className="h-9 text-base"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL} className="text-base">{t("pricingManager.logs.allAuthors", "All authors")}</SelectItem>
              {[...authors.entries()].map(([id, name]) => (
                <SelectItem key={id} value={String(id)} className="text-base">{name}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label className="flex flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.logs.from", "From")}
          <input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); setPage(1) }} data-testid="pm-logs-from" className={inputClass} />
        </label>
        <label className="flex flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.logs.to", "To")}
          <input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); setPage(1) }} data-testid="pm-logs-to" className={inputClass} />
        </label>
        <label className="flex min-w-[220px] flex-1 flex-col gap-1 text-base font-medium text-gray-800">
          {t("pricingManager.logs.text", "Search text")}
          <input type="search" value={textInput} onChange={(e) => setTextInput(e.target.value)} placeholder={t("pricingManager.logs.textPlaceholder", "Product, field, scope or author")} data-testid="pm-logs-text" className={inputClass} />
        </label>
        {filtered ? (
          <Button
            type="button"
            variant="secondary"
            className="h-9 text-base"
            data-testid="pm-logs-clear"
            onClick={() => { setScopeFilter(ALL); setProductId(ALL); setAuthorId(ALL); setFrom(""); setTo(""); setTextInput(""); setText(""); setPage(1) }}
          >
            {t("pricingManager.filters.clear", "Clear filters")}
          </Button>
        ) : null}
      </section>

      {jumpError ? <p role="alert" className="text-base text-[#CF0202]">{jumpError}</p> : null}

      {logs.isLoading ? (
        <div className="flex items-center justify-center gap-2 py-12 text-base text-gray-700" data-testid="pm-logs-loading">
          <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
          {t("pricingManager.logs.loading", "Loading the log...")}
        </div>
      ) : isPricingManagerDisabled(logs.error) ? (
        <div data-testid="pm-disabled" className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center text-base text-gray-700">
          {t("pricingManager.disabled", "The Pricing Manager is not turned on for your lab yet.")}
        </div>
      ) : logs.isError ? (
        <div role="alert" data-testid="pm-logs-error" className="flex flex-col items-center gap-3 rounded-lg border border-gray-200 bg-white p-8 text-center text-base">
          <p className="text-[#CF0202]">{logs.error instanceof Error ? logs.error.message : t("pricingManager.logs.error", "Could not load the log.")}</p>
          <Button type="button" variant="outline" onClick={() => logs.refetch()}>{t("pricingManager.retry", "Try again")}</Button>
        </div>
      ) : rows.length === 0 ? (
        <div data-testid="pm-logs-empty" className="rounded-lg border border-dashed border-gray-300 bg-white p-8 text-center text-base text-gray-700">
          {filtered ? t("pricingManager.logs.emptyFiltered", "No changes match these filters.") : t("pricingManager.logs.empty", "No price changes have been published yet.")}
        </div>
      ) : (
        <div className="rounded-lg border border-gray-200 bg-white" aria-busy={logs.isFetching}>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[980px] text-base" data-testid="pm-logs-table">
              <thead>
                <tr className="border-b border-gray-200 bg-[#F2F2F2] text-left text-gray-700">
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.published", "Published")}</th>
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.effective", "Effective")}</th>
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.author", "Author")}</th>
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.scope", "Scope")}</th>
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.change", "Change")}</th>
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.oldNew", "Old to new")}</th>
                  <th className="px-2 py-2 font-semibold">{t("pricingManager.logs.offices", "Offices")}</th>
                  <th className="px-2 py-2"><span className="sr-only">{t("pricingManager.table.actions", "Actions")}</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} data-testid={`pm-log-row-${r.id}`} className="border-b border-[#EDEEF0] align-top hover:bg-[#EAF3FB] last:border-0">
                    <td className="px-2 py-2">{formatInstant(r.published_at, timeZone)}</td>
                    <td className="px-2 py-2">{r.effective_at ? formatInstant(r.effective_at, timeZone) : ""}</td>
                    <td className="px-2 py-2">{r.author_name}</td>
                    <td className="px-2 py-2">{scopeLabel(r)}</td>
                    <td className="px-2 py-2">
                      <div className="font-medium text-gray-900">{r.product_name ? `${r.product_name} · ${r.field_label}` : r.field_label}</div>
                    </td>
                    <td className="px-2 py-2 tabular-nums" data-testid={`pm-log-change-${r.id}`}>
                      {oldText(r)} <span aria-hidden="true">→</span> <span className="font-medium">{newText(r)}</span>
                    </td>
                    <td className="px-2 py-2 tabular-nums">
                      {t("pricingManager.logs.applied", "Applied {{applied}}, skipped {{skipped}}", { applied: r.applied_count, skipped: r.skipped_count })}
                    </td>
                    <td className="px-2 py-2 text-right">
                      <Button type="button" variant="outline" className="h-9 text-base" disabled={locate.isPending} onClick={() => jump(r)} data-testid={`pm-log-jump-${r.id}`}>
                        {t("pricingManager.logs.jump", "Jump to change")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {pagination && pagination.last_page > 1 ? (
        <div className="flex items-center justify-between gap-3 text-base text-gray-700" data-testid="pm-logs-pagination">
          <span>{t("pricingManager.pagination.range", "Showing {{from}}-{{to}} of {{total}}", { from: pagination.from ?? 0, to: pagination.to ?? 0, total: pagination.total })}</span>
          <div className="flex items-center gap-2">
            <Button type="button" variant="secondary" disabled={pagination.current_page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>{t("pricingManager.pagination.previous", "Previous")}</Button>
            <Button type="button" variant="secondary" disabled={pagination.current_page >= pagination.last_page} onClick={() => setPage((p) => p + 1)}>{t("pricingManager.pagination.next", "Next")}</Button>
          </div>
        </div>
      ) : null}

      <PmModal
        open={snapshot !== null}
        onOpenChange={(open) => {
          if (!open) setSnapshot(null)
        }}
        testId="pm-log-snapshot"
        title={t("pricingManager.logs.snapshotTitle", "This row no longer exists")}
        description={t("pricingManager.logs.snapshotBody", "The product or field was removed or changed. This is what was saved when the change was published.")}
      >
        {snapshot ? (
          <dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-base" data-testid="pm-log-snapshot-body">
            <dt className="font-semibold">{t("pricingManager.logs.change", "Change")}</dt>
            <dd>{snapshot.product_name ? `${snapshot.product_name} · ${snapshot.field_label}` : snapshot.field_label}</dd>
            <dt className="font-semibold">{t("pricingManager.logs.scope", "Scope")}</dt>
            <dd>{scopeLabel(snapshot)}</dd>
            <dt className="font-semibold">{t("pricingManager.logs.oldNew", "Old to new")}</dt>
            <dd>{oldText(snapshot)} → {newText(snapshot)}</dd>
            <dt className="font-semibold">{t("pricingManager.logs.author", "Author")}</dt>
            <dd>{snapshot.author_name}</dd>
            <dt className="font-semibold">{t("pricingManager.logs.published", "Published")}</dt>
            <dd>{formatInstant(snapshot.published_at, timeZone)}</dd>
            <dt className="font-semibold">{t("pricingManager.logs.effective", "Effective")}</dt>
            <dd>{snapshot.effective_at ? formatInstant(snapshot.effective_at, timeZone) : ""}</dd>
          </dl>
        ) : null}
      </PmModal>
    </main>
  )
}
