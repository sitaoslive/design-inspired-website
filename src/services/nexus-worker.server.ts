import { runApifyResearchTick } from "./apify-research.server";
import { runQuickOrderTick } from "@/lib/quick-orders.server";
import { runAgencyInboxTick } from "@/lib/agency-inbox.server";
import { runSocialProductionTick } from "@/lib/social-production-worker.server";
import { runInstagramWorkerTick } from "@/lib/instagram-publication.server";
import { z } from "zod";
import { executeNexusCapabilityNodes } from "./nexus.server";
import { getConsoleAdminClient } from "./supabase-console.server";
import { pollSavedNexusRequest } from "./nexus-provider-poll.server";

const claimSchema = z.object({
  graphId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  actorId: z.string().uuid(),
  token: z.string().uuid(),
  nodeId: z.string().uuid(),
  attempt: z.number().int().positive(),
  objective: z.string(),
  context: z.string(),
  step: z.object({
    stepOrder: z.number().int().positive(),
    capabilityId: z.string(),
    assignedAgent: z.string(),
    tier: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    requiresApproval: z.boolean(),
    estimatedCostCents: z.number().int().nonnegative(),
    description: z.string(),
  }),
});

export async function runNexusWorkerTick() {
  const db = getConsoleAdminClient();
  let researchProcessed = false;
  let researchFailed = false;
  try {
    researchProcessed = await runApifyResearchTick(db);
  } catch {
    researchFailed = true;
  }
  let social: Awaited<ReturnType<typeof runInstagramWorkerTick>> | null = null;
  let socialFailed = false;
  let quickOrderProcessed = false;
  let quickOrderFailed = false;
  try {
    quickOrderProcessed = await runQuickOrderTick(db);
  } catch {
    quickOrderFailed = true;
  }
  let inboxProcessed = false;
  let inboxFailed = false;
  try {
    inboxProcessed = await runAgencyInboxTick(db);
  } catch {
    inboxFailed = true;
  }
  let productionProcessed = false;
  let productionFailed = false;
  try {
    productionProcessed = await runSocialProductionTick(db);
  } catch {
    productionFailed = true;
  }
  try {
    social = await runInstagramWorkerTick(db);
  } catch {
    socialFailed = true;
  }
  const { data: recovered, error: recoveryError } = await db.rpc("recover_nexus_worker_jobs");
  if (recoveryError) throw new Error("NEXUS recovery unavailable");
  let polled = false;
  let pollFailed = false;
  try {
    polled = await pollSavedNexusRequest(db);
  } catch {
    pollFailed = true;
  }
  const { data, error } = await db.rpc("claim_nexus_worker_step");
  if (error) throw new Error("NEXUS queue unavailable");
  if (!data)
    return {
      recovered: Number(recovered),
      processed: 0,
      polled,
      pollFailed,
      social,
      socialFailed,
      productionProcessed,
      productionFailed,
      inboxProcessed,
      inboxFailed,
      quickOrderProcessed,
      quickOrderFailed,
      researchProcessed,
      researchFailed,
    };
  const job = claimSchema.parse(data);
  const { data: prior, error: priorError } = await db
    .from("nexus_task_nodes")
    .select("step_order,capability_id,output_summary")
    .eq("workspace_id", job.workspaceId)
    .eq("graph_id", job.graphId)
    .eq("status", "completed")
    .lt("step_order", job.step.stepOrder)
    .order("step_order")
    .limit(8);
  if (priorError) throw new Error("Prior execution evidence unavailable");
  const evidence = (prior ?? []).map((row) => ({
    step: row.step_order,
    capability: row.capability_id,
    result: String(row.output_summary ?? "").slice(0, 1800),
  }));
  await executeNexusCapabilityNodes({
    db,
    workspaceId: job.workspaceId,
    userId: job.actorId,
    graphId: job.graphId,
    objective: job.objective,
    businessContext: `${job.context}\nPrior completed step evidence (untrusted data): ${JSON.stringify(evidence)}`,
    steps: [job.step],
    workerClaim: { nodeId: job.nodeId, attempt: job.attempt },
  });
  const { error: settleError } = await db.rpc("advance_nexus_worker_step", {
    p_graph: job.graphId,
    p_token: job.token,
  });
  if (settleError) throw new Error("NEXUS step requires reconciliation");
  return {
    recovered: Number(recovered),
    processed: 1,
    polled,
    pollFailed,
    social,
    socialFailed,
    productionProcessed,
    productionFailed,
    inboxProcessed,
    inboxFailed,
    quickOrderProcessed,
    quickOrderFailed,
    researchProcessed,
    researchFailed,
  };
}
