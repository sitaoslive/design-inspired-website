import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";

const metricSchema = z.array(
  z.object({
    source: z.string(),
    campaign: z.string(),
    inquiries: z.number().int().nonnegative(),
    checkoutStarts: z.number().int().nonnegative(),
    paidOrders: z.number().int().nonnegative(),
    sprintNetCents: z.number().int().nonnegative(),
    serviceNetCents: z.number().int().nonnegative(),
  }),
);

export async function readCampaignMetrics(db: SupabaseClient, workspaceId: string, userId: string) {
  const result = await db.rpc("get_trinity_campaign_metrics", {
    p_workspace: workspaceId,
    p_actor: userId,
  });
  if (result.error) throw new Error("Campaign results unavailable. Apply migration 0061.");
  return metricSchema.parse(result.data);
}
