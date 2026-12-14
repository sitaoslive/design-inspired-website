import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

export const refreshTrinityDecisionsFn = createServerFn({ method: "POST" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { error } = await ctx.db.rpc("refresh_trinity_decisions", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
  });
  if (error) throw new Error("Executive review unavailable. Check migration 0046.");
  return { refreshed: true };
});

export const decideTrinityRecommendationFn = createServerFn({ method: "POST" })
  .inputValidator((data) =>
    z
      .object({
        id: z.string().uuid(),
        action: z.enum(["approve", "reject", "complete", "delegate"]),
        note: z.string().trim().max(1000),
      })
      .parse(data),
  )
  .handler(async ({ data }) => {
    const ctx = await requireWorkspaceMember();
    if (ctx.role !== "owner") throw new Error("Owner access required");
    if (data.action === "delegate") {
      const { data: graphId, error } = await ctx.db.rpc("prepare_trinity_decision_graph", {
        p_workspace: ctx.workspaceId,
        p_actor: ctx.userId,
        p_decision: data.id,
      });
      if (error || typeof graphId !== "string") throw new Error("Could not prepare NEXUS plan");
      return { status: "awaiting_approval" };
    }
    const { data: status, error } = await ctx.db.rpc("decide_trinity_recommendation", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_decision: data.id,
      p_action: data.action,
      p_note: data.note,
    });
    if (error) throw new Error("Decision not confirmed. Refresh and check its status.");
    return { status: String(status) };
  });
