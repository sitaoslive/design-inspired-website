import { z } from "zod";
import { readMuseBusinessSnapshot, museSnapshotSchema } from "@/services/muse-business.server";
import { normalizeProviderObservation } from "@/domain/provider-observation";
import {
  getFalRequestResult,
  getFalRequestStatus,
  getLtxGenerationStatus,
} from "@/services/external-adapters.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { syncApifyResearchRun } from "@/services/research.server";
import { requireWorkspaceMember } from "@/services/supabase-console.server";
import { executeNexusCapabilityNodes, finishNexusGraph } from "@/services/nexus.server";

export async function checkNexusProviderResult(graphId: string, nodeId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data: g, error: gError } = await ctx.db
    .from("nexus_task_graphs")
    .select("status")
    .eq("id", graphId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (gError || g?.status !== "waiting_provider")
    throw new Error("Workflow is not waiting for a provider");
  const { data: n, error } = await ctx.db
    .from("nexus_task_nodes")
    .select("status,capability_id,provider_request_id,provider_model_id,provider_observation")
    .eq("id", nodeId)
    .eq("graph_id", graphId)
    .eq("workspace_id", ctx.workspaceId)
    .single();
  if (
    error ||
    !n ||
    n.status !== "waiting_provider" ||
    typeof n.provider_request_id !== "string" ||
    ["result_available", "provider_failed"].includes(String(n.provider_observation?.state))
  )
    throw new Error("No recoverable provider request");
  if (!(await checkRateLimitEdge(ctx.db, "nexus-poll:" + nodeId, 3)).allowed)
    throw new Error("Please wait before checking again");
  let observation;
  if (n.capability_id === "ltx_video")
    observation = normalizeProviderObservation(await getLtxGenerationStatus(n.provider_request_id));
  else if (n.capability_id === "apify_research") {
    const result = await syncApifyResearchRun({
      db: ctx.db,
      workspaceId: ctx.workspaceId,
      runId: n.provider_request_id,
    });
    observation = {
      state:
        result.status === "succeeded"
          ? "result_available"
          : result.status === "failed"
            ? "provider_failed"
            : "pending",
      providerStatus: result.providerStatus,
      resultUrl: null,
      recordsIngested: result.recordsIngested,
    };
  } else if (n.capability_id === "n8n_workflows") {
    const { data: job, error: jobError } = await ctx.db
      .from("jobs")
      .select("status,output,last_error,kind")
      .eq("id", n.provider_request_id)
      .eq("workspace_id", ctx.workspaceId)
      .maybeSingle();
    if (jobError || !job) throw new Error("Background workflow job unavailable");
    const state =
      job.status === "succeeded"
        ? "result_available"
        : job.status === "failed"
          ? "provider_failed"
          : "pending";
    observation = {
      state,
      providerStatus: String(job.status).toUpperCase(),
      resultUrl: null,
      jobKind: String(job.kind),
      ...(job.status === "succeeded"
        ? { resultSummary: JSON.stringify(job.output ?? {}).slice(0, 1000) }
        : {}),
      ...(job.status === "failed"
        ? { errorCode: String(job.last_error ?? "n8n_failed").slice(0, 120) }
        : {}),
    };
  } else if (n.capability_id === "fal_image" && n.provider_model_id === "fal-ai/flux/schnell") {
    const status = await getFalRequestStatus(n.provider_model_id, n.provider_request_id);
    const r =
      status && typeof status === "object" && "status" in status && status.status === "COMPLETED"
        ? await getFalRequestResult(n.provider_model_id, n.provider_request_id)
        : undefined;
    observation = normalizeProviderObservation(status, r);
  } else throw new Error("Provider recovery is not implemented for this capability");
  const { data, error: saveError } = await ctx.db.rpc("record_nexus_provider_observation", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_graph: graphId,
    p_node: nodeId,
    p_request: n.provider_request_id,
    p_observation: observation,
  });
  if (saveError || data !== true)
    throw new Error("Provider evidence not saved; refresh before retrying");
  return observation;
}

export async function resolveNexusProviderResult(input: {
  graphId: string;
  nodeId: string;
  costCents: number;
  evidence: string;
}) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("resolve_nexus_provider_result", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_graph: input.graphId,
    p_node: input.nodeId,
    p_cost: input.costCents,
    p_evidence: input.evidence,
  });
  if (error || !data)
    throw new Error(
      "Result could not be reconciled. Refresh and confirm terminal provider evidence and cost.",
    );
  return { status: String(data.status), summary: String(data.summary) };
}

const resumeSchema = z.object({
  objective: z.string(),
  context: z.string(),
  steps: z
    .array(
      z.object({
        stepOrder: z.number().int().positive(),
        capabilityId: z.string(),
        assignedAgent: z.string(),
        tier: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
        requiresApproval: z.boolean(),
        estimatedCostCents: z.number().int().nonnegative(),
        description: z.string(),
      }),
    )
    .min(1)
    .max(20),
});

export async function resumeNexusRemaining(graphId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("claim_nexus_remaining", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_graph: graphId,
  });
  if (error || !data)
    throw new Error(
      "Remaining work could not be claimed. Check approved budget and resolved dependencies.",
    );
  const plan = resumeSchema.parse(data);
  await executeNexusCapabilityNodes({
    db: ctx.db,
    workspaceId: ctx.workspaceId,
    userId: ctx.userId,
    graphId,
    objective: plan.objective,
    businessContext: plan.context,
    steps: plan.steps,
  });
  return finishNexusGraph(ctx.db, ctx.workspaceId, graphId);
}

export async function getMuseBusinessSnapshot() {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  return readMuseBusinessSnapshot(ctx.db, ctx.workspaceId, ctx.userId);
}

const internalActionResult = z.object({
  conversationId: z.string().uuid(),
  action: z.enum(["snapshot", "daily_review", "prepare_drafts"]),
  snapshot: museSnapshotSchema,
  message: z.string(),
});

export async function runMuseInternalAction(input: {
  requestId: string;
  conversationId?: string | undefined;
  action: "snapshot" | "daily_review" | "prepare_drafts";
  limit: number;
}) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("run_muse_internal_action", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_request: input.requestId,
    p_conversation: input.conversationId ?? null,
    p_action: input.action,
    p_limit: input.limit,
  });
  if (error || !data)
    throw new Error(
      "Internal action not confirmed. Retry the same request or review conversation history.",
    );
  return internalActionResult.parse(data);
}
