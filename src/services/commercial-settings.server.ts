import type { SupabaseClient } from "@supabase/supabase-js";
import type { RevenueOffer } from "@/domain/revenue-agent";
export async function getCommercialSettings(
  db: SupabaseClient,
  workspaceId: string,
): Promise<{ targetCents: number; catalogue: RevenueOffer[] }> {
  const [ws, offers] = await Promise.all([
    db.from("workspaces").select("monthly_revenue_target_cents").eq("id", workspaceId).single(),
    db
      .from("offers")
      .select("code,name,price_usd_cents,estimated_internal_cost_cents")
      .eq("active", true)
      .order("name"),
  ]);
  if (ws.error || offers.error || !ws.data)
    throw new Error("Commercial settings unavailable. Check migration 0012.");
  const targetCents = Number(ws.data.monthly_revenue_target_cents);
  if (!Number.isSafeInteger(targetCents) || targetCents <= 0)
    throw new Error("Invalid revenue target");
  return {
    targetCents,
    catalogue: (offers.data ?? []).map((o) => ({
      code: String(o.code),
      name: String(o.name),
      priceUsdCents: Number(o.price_usd_cents),
      estimatedInternalCostCents:
        o.estimated_internal_cost_cents == null ? null : Number(o.estimated_internal_cost_cents),
    })),
  };
}
