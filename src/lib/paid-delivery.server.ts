import { requireWorkspaceMember } from "@/services/supabase-console.server";
export async function listPaidDeliveryJobs() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db
    .from("jobs")
    .select("id,kind,status,attempts,last_error,output,created_at")
    .eq("workspace_id", ctx.workspaceId)
    .in("kind", ["onboarding.start", "engine.monthly"])
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error("Paid delivery queue unavailable. Check migration 0037.");
  return (data ?? []).map((j) => ({
    id: String(j.id),
    kind: String(j.kind),
    status: String(j.status),
    attempts: Number(j.attempts),
    error: typeof j.last_error === "string" ? j.last_error : null,
    prepared: j.output?.stage === "owner_task_prepared",
    createdAt: String(j.created_at),
  }));
}
export async function runPaidDeliveryJobs() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("run_paid_delivery_jobs", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_limit: 10,
  });
  if (error || !data) throw new Error("Paid delivery preparation not confirmed");
  return { prepared: Number(data.prepared), failed: Number(data.failed) };
}
