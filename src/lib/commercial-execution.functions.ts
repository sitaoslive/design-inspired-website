import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
export const prepareCommercialDraftsFn = createServerFn({ method: "POST" })
  .inputValidator((d) => z.object({ limit: z.number().int().min(1).max(5) }).parse(d))
  .handler(async ({ data }) => {
    const ctx = await requireWorkspaceMember();
    if (ctx.role !== "owner") throw new Error("Owner access required");
    const { data: r, error } = await ctx.db.rpc("prepare_commercial_drafts", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_limit: data.limit,
    });
    if (error || !r) throw new Error("Draft preparation failed. Check migration 0024.");
    return { created: Number(r.created), remainingQueueCapacity: Number(r.remainingQueueCapacity) };
  });

export const getCommercialScheduleFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const [schedule, health] = await Promise.all([
    ctx.db
      .from("workspace_review_schedules")
      .select(
        "enabled,commercial_drafts_enabled,commercial_draft_limit,last_drafts_created,last_drafts_at",
      )
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle(),
    ctx.db
      .from("review_scheduler_health")
      .select("last_tick_at")
      .eq("singleton", true)
      .maybeSingle(),
  ]);
  if (schedule.error || health.error)
    throw new Error("Commercial schedule unavailable. Check migration 0026.");
  const tick = health.data?.last_tick_at ? String(health.data.last_tick_at) : null;
  return {
    reviewEnabled: schedule.data?.enabled === true,
    enabled: schedule.data?.commercial_drafts_enabled === true,
    limit: Number(schedule.data?.commercial_draft_limit ?? 5),
    lastCreated:
      schedule.data?.last_drafts_created == null ? null : Number(schedule.data.last_drafts_created),
    lastAt: schedule.data?.last_drafts_at ? String(schedule.data.last_drafts_at) : null,
    workerActive: tick !== null && Date.now() - Date.parse(tick) < 45 * 60000,
  };
});
export const saveCommercialScheduleFn = createServerFn({ method: "POST" })
  .inputValidator((d) =>
    z.object({ enabled: z.boolean(), limit: z.number().int().min(1).max(5) }).parse(d),
  )
  .handler(async ({ data }) => {
    const ctx = await requireWorkspaceMember();
    if (ctx.role !== "owner") throw new Error("Owner access required");
    const { data: r, error } = await ctx.db.rpc("save_commercial_draft_schedule", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_enabled: data.enabled,
      p_limit: data.limit,
    });
    if (error || r !== true) throw new Error("Commercial schedule could not be saved.");
    return { ok: true };
  });
