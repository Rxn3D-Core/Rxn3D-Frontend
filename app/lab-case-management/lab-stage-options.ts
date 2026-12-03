import { apiClient } from "@/lib/api/client"

export async function fetchLabStageNames(customerId: number): Promise<string[]> {
  const { data } = await apiClient.get<{ name: string }[]>("/library/stages", {
    params: { customer_id: customerId, lang: "en" },
  })
  const names = data.map((stage) => stage.name.trim()).filter(Boolean)
  return [...new Set(names)].sort((a, b) => a.localeCompare(b))
}
