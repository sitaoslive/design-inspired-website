import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requirePlatformOwner } from "./admin-settings.server";
import { verifiedHqWorkspace } from "@/services/legacy-n8n-scope.server";

async function privateOwner() {
  const ctx = await requirePlatformOwner();
  if ((await verifiedHqWorkspace(ctx.db)) !== ctx.workspaceId)
    throw new Error("Verified private HQ required");
  return ctx;
}

export const listN8nHoldsFn = createServerFn({ method: "GET" }).handler(async () => {
  const ctx = await privateOwner();
  const result = await ctx.db
    .from("trinity_n8n_budget_holds")
    .select(
      "job_id,attempt,reserved_cents,created_at,jobs!inner(kind,status),budget_reservations!inner(status)",
    )
    .eq("workspace_id", ctx.workspaceId)
    .eq("budget_reservations.status", "reserved")
    .order("created_at")
    .limit(50);
  if (result.error) throw new Error("n8n financial records unavailable");
  return z
    .array(
      z.object({
        job_id: z.string().uuid(),
        attempt: z.number().int().positive(),
        reserved_cents: z.number().int().positive(),
        created_at: z.string(),
        jobs: z.object({ kind: z.string(), status: z.string() }),
      }),
    )
    .parse(result.data ?? []);
});

export const reconcileN8nCostFn = createServerFn({ method: "POST" })
  .inputValidator((raw) =>
    z
      .object({
        jobId: z.string().uuid(),
        actualCents: z.number().int().min(0).max(100000000),
        evidence: z.string().trim().min(10).max(1000),
        verified: z.literal(true),
      })
      .parse(raw),
  )
  .handler(async ({ data }) => {
    const ctx = await privateOwner();
    const result = await ctx.db.rpc("reconcile_trinity_n8n_cost", {
      p_workspace: ctx.workspaceId,
      p_actor: ctx.userId,
      p_job: data.jobId,
      p_actual: data.actualCents,
      p_evidence: data.evidence,
    });
    if (result.error || (result.data !== "applied" && result.data !== "duplicate"))
      throw new Error("Charge not reconciled. Verify final billing and refresh the job.");
    return { reconciled: true, duplicate: result.data === "duplicate" };
  });
