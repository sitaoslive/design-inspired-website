import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

async function owner() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner required");
  return ctx;
}
export const listInferenceHoldsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await owner();
  const cutoff = new Date(Date.now() - 10 * 60000).toISOString();
  const result = await ctx.db
    .from("trinity_inference_attempts")
    .select(
      "id,provider,model_id,request_id,status,created_at,budget_reservations!inner(reserved_cents,status)",
    )
    .eq("workspace_id", ctx.workspaceId)
    .eq("budget_reservations.status", "reserved")
    .or("status.eq.uncertain,and(status.eq.running,created_at.lt." + cutoff + ")")
    .order("created_at")
    .limit(50);
  if (result.error) throw new Error("Inference reconciliation unavailable");
  return z
    .array(
      z.object({
        id: z.string().uuid(),
        provider: z.string(),
        model_id: z.string(),
        request_id: z.string(),
        status: z.string(),
        created_at: z.string(),
        budget_reservations: z.object({
          reserved_cents: z.number().int().nonnegative(),
          status: z.literal("reserved"),
        }),
      }),
    )
    .parse(result.data ?? []);
});
export const reconcileInferenceFn = createServerFn({ method: "POST" })
  .inputValidator((raw) =>
    z
      .object({
        id: z.string().uuid(),
        actualCents: z.number().int().min(0).max(100000000),
        evidence: z.string().trim().min(10).max(1000),
      })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    const ctx = await owner();
    const result = await ctx.db.rpc("reconcile_trinity_inference", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_attempt: data.id,
      p_actual: data.actualCents,
      p_evidence: data.evidence,
    });
    if (result.error || result.data !== true)
      throw new Error("Hold not reconciled. Refresh the list and check the provider invoice.");
    return { reconciled: true };
  });
