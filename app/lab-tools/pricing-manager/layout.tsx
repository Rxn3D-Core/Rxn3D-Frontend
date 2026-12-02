import type React from "react"
import type { Metadata } from "next"
import { DashboardSidebar } from "@/components/dashboard/dashboard-sidebar"
import { Header } from "@/components/header"
import { PricingManagerSidebar } from "@/components/pricing-manager/pricing-manager-sidebar"
import { PanelRoute } from "@/components/panel-route"
import { ProtectedRoute } from "@/components/protected-route"

// RXN-162 (RXN-168): Lab tools > Pricing Manager. Same shell as the other Lab tools pages.
export const metadata: Metadata = {
  title: "Pricing Manager - RXn3D LMS",
  robots: { index: false, follow: false },
}

export default function PricingManagerLayout({ children }: { children: React.ReactNode }) {
  return (
    <ProtectedRoute>
      <PanelRoute panel="lab">
        <div className="flex h-[100dvh] overflow-hidden bg-[#F9F9F9]">
          <DashboardSidebar />
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            <Header />
            <div className="flex min-h-0 flex-1 overflow-hidden">
              <PricingManagerSidebar />
              <div className="min-h-0 min-w-0 flex-1 overflow-hidden">{children}</div>
            </div>
          </div>
        </div>
      </PanelRoute>
    </ProtectedRoute>
  )
}
