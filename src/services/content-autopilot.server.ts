import { z } from "zod";
import { CONTENT_AUTOPILOT_POLICY, dailyContentSchema } from "@/domain/content-autopilot";
import { getConsoleAdminClient } from "./supabase-console.server";
import { executeIntelligentTask } from "./trinity-intelligence.server";
import { readGrowthOffers } from "./trinity-growth.server";
import { readCampaignMetrics } from "./campaign-metrics.server";
import { readInstagramSnapshot } from "./instagram-insights.server";

export async function prepareDailyContent() {
  const owner = process.env["TRINITY_PLATFORM_OWNER_USER_ID"];
  if (!owner) throw new Error("HQ owner required");
  const db = getConsoleAdminClient();
  const claim = await db.rpc("claim_trinity_content_plan", { p_owner: owner });
  if (claim.error) throw new Error("Content queue unavailable");
  if (!claim.data) return { processed: false };
  const job = z
    .object({ id: z.string().uuid(), workspaceId: z.string().uuid(), token: z.string().uuid() })
    .parse(claim.data);
  let plan: z.infer<typeof dailyContentSchema> | null = null;
  try {
    const [offers, campaigns, instagram] = await Promise.all([
      readGrowthOffers(db),
      readCampaignMetrics(db, job.workspaceId, owner),
      readInstagramSnapshot(db, job.workspaceId).catch(() => null),
    ]);
    const active = offers
      .filter((o) => o.active)
      .slice(0, 20)
      .map(({ code, name, description, deliverables }) => ({
        code,
        name,
        description,
        deliverables,
      }));
    if (!active.length) throw new Error("No active offer");
    const result = await executeIntelligentTask({
      db,
      workspaceId: job.workspaceId,
      userId: owner,
      agentId: "content_director",
      taskCategory: "campaign_planning",
      routingMode: "balanced",
      instructions: CONTENT_AUTOPILOT_POLICY,
      prompt: JSON.stringify({
        activeOffers: active,
        recordedCampaigns: campaigns,
        instagram,
      }).slice(0, 18000),
      skipCache: true,
    });
    const parsed = dailyContentSchema.parse(JSON.parse(result.text));
    if (!active.some((o) => o.code === parsed.offerCode)) throw new Error("Unknown offer");
    plan = parsed;
  } catch {
    /* preserve ambiguous paid attempts; owner reviews the plan state */
  }
  const saved = await db.rpc("finish_trinity_content_plan", {
    p_workspace: job.workspaceId,
    p_id: job.id,
    p_token: job.token,
    p_plan: plan,
  });
  if (saved.error || saved.data !== true) throw new Error("Content plan outcome requires review");
  return { processed: true, ready: plan !== null };
}
export async function runContentAutopilotTick() {
  if (process.env["TRINITY_CONTENT_AUTOPILOT_ENABLED"] !== "true") return { processed: false };
  return prepareDailyContent();
}
