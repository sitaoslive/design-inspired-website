import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

export const refreshTrinityDecisionsFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { error } = await ctx.db.rpc("refresh_trinity_decisions", {
    p_workspace: ctx.workspaceId, p_actor: ctx.userId,
  });
  if (error) throw new Error("Executive review unavailable. Check migration 0046.");
  return { refreshed: true };
});

export const decideTrinityRecommendationFn = createServerFn({ method: "POST" })
  .inputValidator((data) => z.object({
    id: z.string().uuid(),
    action: z.enum(["approve", "reject", "complete"]),
    note: z.string().trim().max(1000),
  }).parse(data))
  .handler(async ({ data }) => {
    const ctx = await requireWorkspaceMember();
    if (ctx.role !== "owner") throw new Error("Owner access required");
    const { data: status, error } = await ctx.db.rpc("decide_trinity_recommendation", {
      p_workspace: ctx.workspaceId, p_actor: ctx.userId, p_decision: data.id,
      p_action: data.action, p_note: data.note,
    });
    if (error) throw new Error("Decision not confirmed. Refresh and check its status.");
    return { status: String(status) };
  });
