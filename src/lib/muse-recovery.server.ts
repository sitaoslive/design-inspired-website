import { z } from "zod";
import { checkApifyResearchResult } from "@/services/apify-recovery.server";
import { readMuseBusinessSnapshot, museSnapshotSchema } from "@/services/muse-business.server";
import { normalizeProviderObservation } from "@/domain/provider-observation";
import {
  getFalRequestResult,
  getFalRequestStatus,
  getLtxGenerationStatus,
} from "@/services/external-adapters.server";
import { checkRateLimitEdge } from "@/lib/rate-limit.server";
import { requireWorkspaceMember } from "@/services/supabase-console.server";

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
  else if (
    n.capability_id === "apify_research" &&
    n.provider_model_id === "apify/google-search-scraper"
  )
    observation = await checkApifyResearchResult(n.provider_request_id);
  else if (n.capability_id === "fal_image" && n.provider_model_id === "fal-ai/flux/schnell") {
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

export async function resumeNexusRemaining(graphId: string) {
  const ctx = await requireWorkspaceMember();
  if (ctx.role !== "owner") throw new Error("Owner access required");
  const { data, error } = await ctx.db.rpc("enqueue_nexus_remaining", {
    p_workspace: ctx.workspaceId,
    p_actor: ctx.userId,
    p_graph: graphId,
  });
  if (error || data !== true)
    throw new Error("Remaining work could not be queued. Review budget and resolved dependencies.");
  return { status: "queued", summary: "Remaining approved steps queued." };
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
