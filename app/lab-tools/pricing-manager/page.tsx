"use client"

import { Suspense } from "react"
import { PricingManagerPage } from "@/components/pricing-manager/pricing-manager-page"

export default function PricingManagerRoute() {
  return (
    <Suspense fallback={null}>
      <PricingManagerPage />
    </Suspense>
  )
}
