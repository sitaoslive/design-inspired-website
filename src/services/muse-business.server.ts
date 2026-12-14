import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
const count = z.number().int().nonnegative();
export const museSnapshotSchema = z.object({
  capturedAt: z.string(),
  timezone: z.string(),
  localDay: z.string(),
  targetCents: count,
  collectedCents: z.number().int(),
  agencyCollectedCents: z.number().int().nonnegative(),
  saasCollectedCents: z.number().int().nonnegative(),
  mrrCents: count,
  agencyMrrCents: count,
  saasMrrCents: count,
  upgradeEligibleCount: count,
  estimatedAiCostCents: count,
  recordedDirectCostCents: count,
  recordedContributionCents: z.number().int(),
  gapCents: count,
  replies: count,
  qualified: count,
  drafts: count,
  uncertain: count,
  overdue: count,
  renewals: count,
  sendsToday: count,
  sendCap: count,
  pendingApprovals: count,
  missingCosts: count,
});
export async function readMuseBusinessSnapshot(
  db: SupabaseClient,
  workspaceId: string,
  userId: string,
) {
  const { data, error } = await db.rpc("get_muse_business_snapshot", {
    p_workspace: workspaceId,
    p_actor: userId,
  });
  if (error || !data) throw new Error("Live business snapshot unavailable. Check migration 0044.");
  return museSnapshotSchema.parse(data);
}
