"use client"

import type React from "react"
import { useState } from "react"
import { Maximize2, Minimize2, X } from "lucide-react"
import { useTranslation } from "react-i18next"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { cn } from "@/lib/utils"

interface PmModalProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  description?: string
  testId: string
  /** Footer with the primary actions. */
  footer?: React.ReactNode
  children: React.ReactNode
  /** Width class when not maximized. */
  widthClass?: string
}

/** Feature modal with working Maximize (about 95% of the viewport), Restore and Close (handoff, modals). */
export function PmModal({ open, onOpenChange, title, description, testId, footer, children, widthClass = "max-w-3xl" }: PmModalProps) {
  const { t } = useTranslation()
  const [maximized, setMaximized] = useState(false)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid={testId}
        showCloseButton={false}
        className={cn(
          "flex flex-col gap-0 overflow-hidden p-0",
          maximized ? "h-[95vh] max-h-[95vh] w-[95vw] max-w-[95vw]" : `max-h-[90vh] w-[calc(100vw-2rem)] ${widthClass}`,
        )}
      >
        <div className="flex items-start justify-between gap-3 border-b border-[#E0E0E0] px-5 py-4">
          <div className="min-w-0">
            <DialogTitle className="text-xl font-semibold leading-snug text-gray-900">{title}</DialogTitle>
            {description ? <DialogDescription className="mt-1 text-base text-gray-600">{description}</DialogDescription> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              data-testid={`${testId}-maximize`}
              onClick={() => setMaximized((v) => !v)}
              aria-label={maximized ? t("pricingManager.modal.restore", "Restore") : t("pricingManager.modal.maximize", "Maximize")}
              title={maximized ? t("pricingManager.modal.restore", "Restore") : t("pricingManager.modal.maximize", "Maximize")}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-[#1162A8] hover:bg-[#dfeefb] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
            >
              {maximized ? <Minimize2 className="h-5 w-5" aria-hidden="true" /> : <Maximize2 className="h-5 w-5" aria-hidden="true" />}
            </button>
            <button
              type="button"
              data-testid={`${testId}-close`}
              onClick={() => onOpenChange(false)}
              aria-label={t("pricingManager.modal.close", "Close")}
              title={t("pricingManager.modal.close", "Close")}
              className="inline-flex h-11 w-11 items-center justify-center rounded-lg text-gray-700 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1162A8]"
            >
              <X className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-auto px-5 py-4 text-base">{children}</div>
        {footer ? <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E0E0E0] px-5 py-3 [&_button]:text-base">{footer}</div> : null}
      </DialogContent>
    </Dialog>
  )
}
