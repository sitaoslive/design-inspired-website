import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildNexusTaskPlan,
  getCapability,
  type PlannedTaskStep,
} from "@/domain/capability-registry";
import { executeIntelligentTask } from "./trinity-intelligence.server";
import {
  listGmailThreads,
  notifyFramerCms,
  runFalModel,
  runLtxStudioRender,
} from "./external-adapters.server";
import { runIncrementalResearch } from "./research.server";

export type MuseInteractionMode = "ASK" | "PLAN" | "EXECUTE";

const IN_FLIGHT_FINGERPRINTS = new Map<string, Promise<NexusExecutionOutcome>>();

export interface NexusExecutionOutcome {
  graphId: string | null;
  mode: MuseInteractionMode;
  status: string;
  answer: string;
  steps: PlannedTaskStep[];
  estimatedCostCents: number;
  requiresApproval: boolean;
  modelId: string;
  provider: string;
  cacheHit: boolean;
}

export async function reserveWorkspaceBudget(
  db: SupabaseClient,
  workspaceId: string,
  graphId: string | null,
  cents: number,
): Promise<{ reserved: boolean; reservationId?: string; reason?: string }> {
  if (!Number.isSafeInteger(cents) || cents < 0) return { reserved: false, reason: "invalid_cost" };
  const { data, error } = await db.rpc("reserve_nexus_budget", {
    p_workspace: workspaceId, p_graph: graphId, p_cents: cents,
  });
  if (error || !data || data.reserved !== true) {
    return { reserved: false, reason: error ? "budget_reservation_failed" : String(data?.reason ?? "budget_reservation_failed") };
  }
  return { reserved: true, ...(typeof data.reservationId === "string" ? { reservationId: data.reservationId } : {}) };
}

export async function releaseBudgetReservation(
  db: SupabaseClient,
  reservationId?: string,
): Promise<void> {
  if (!reservationId) return;
  await db
    .from("budget_reservations")
    .update({ status: "released" })
    .eq("id", reservationId);
}

export interface NodeExecutionReport {
  stepOrder: number;
  capabilityId: string;
  status: "succeeded" | "blocked" | "failed" | "waiting_provider";
  summary: string;
  actualCostCents: number;
}

export async function executeNexusCapabilityNodes(params: {
  db: SupabaseClient;
  workspaceId: string;
  userId: string;
  graphId: string | null;
  objective: string;
  businessContext: string;
  steps: readonly PlannedTaskStep[];
}): Promise<{
  reports: NodeExecutionReport[];
  totalCostCents: number;
  modelId: string;
  provider: string;
}> {
  const reports: NodeExecutionReport[] = [];
  let totalCostCents = 0;
  let lastModelId = "deterministic_engine";
  let lastProvider = "nexus";

  for (const step of params.steps) {
    if (params.graphId) {
      const {data:claimed,error}=await params.db.from("nexus_task_nodes").update({status:"running"}).eq("graph_id",params.graphId).eq("workspace_id",params.workspaceId).eq("step_order",step.stepOrder).in("status",["queued","awaiting_approval"]).select("id").maybeSingle();
      if(error||!claimed) throw new Error("Task step unavailable or already claimed");
    }
    let nodeStatus: "succeeded" | "blocked" | "failed" | "waiting_provider" = "succeeded";
    let summary = "";
    let stepCost = 0;

    try {
      if (!getCapability(step.capabilityId)) {
        nodeStatus = "blocked";
        summary = "Unknown capability. No action executed.";
      } else if (step.capabilityId === "gmail_inbox") {
        if (!process.env["TRINITY_PLATFORM_OWNER_USER_ID"] || params.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"]) throw new Error("Mailbox access requires the designated platform owner");
        const res = await listGmailThreads("in:inbox", 5);
        summary =
          res.threads.length === 0
            ? "Gmail inbox checked: 0 matching threads."
            : `Retrieved ${res.threads.length} Gmail threads: ${res.threads.map((t) => `[${t.id}] ${t.snippet.slice(0, 80)}`).join(" | ")}`;
      } else if (step.capabilityId === "apify_research") {
        const res = await runIncrementalResearch({
          db: params.db,
          workspaceId: params.workspaceId,
          segment: "general",
          query: params.objective,
          city: "Global",
          limit: 10,
        });
        nodeStatus = res.apifyRunTriggered ? "waiting_provider" : "blocked";
        summary = res.apifyRunTriggered ? `Research submitted; results not yet ingested: ${res.message}` : `Research not executed: ${res.message}`;
        stepCost = res.apifyRunTriggered ? step.estimatedCostCents : 0;
      } else if (step.capabilityId === "ltx_video") {
        const res = await runLtxStudioRender({
          prompt: params.objective,
          aspect_ratio: "16:9",
        });
        nodeStatus = "waiting_provider";
        summary = `Submitted LTX render job: ${JSON.stringify(res).slice(0, 180)}`;
        stepCost = step.estimatedCostCents;
      } else if (step.capabilityId === "fal_image") {
        const res = await runFalModel("fal-ai/flux/schnell", {
          prompt: params.objective,
        });
        nodeStatus = "waiting_provider";
        summary = `Submitted fal.ai image job: ${JSON.stringify(res).slice(0, 180)}`;
        stepCost = step.estimatedCostCents;
      } else if (step.capabilityId === "framer_web") {
        await notifyFramerCms({
          objective: params.objective,
          workspace_id: params.workspaceId,
        });
        nodeStatus = "waiting_provider";
        stepCost = step.estimatedCostCents;
        summary = "Framer handoff submitted; publication not verified.";
      } else if (step.capabilityId === "ghl_crm") {
        nodeStatus = "blocked";
        summary = "No outreach sent or queued. Use the individual message approval flow in Studio Console Queue.";
      } else if (step.capabilityId === "deterministic_engine") {
        summary = "Used the supplied business context. No independent database query or external action executed.";
      } else if (step.capabilityId === "neokens_inference") {
        const ai = await executeIntelligentTask({
          db: params.db,
          workspaceId: params.workspaceId,
          userId: params.userId,
          agentId: step.assignedAgent,
          taskCategory: step.tier >= 3 ? "strategic_reasoning" : "business_analysis",
          routingMode: step.tier >= 3 ? "premium" : "balanced",
          instructions:
            "You are MUSE coordinating execution through NEXUS. Summarize verified outcomes concisely based on provided context.",
          prompt: `Context:\n${params.businessContext}\n\nStep: ${step.description}\nObjective: ${params.objective}`,
        });
        summary = ai.text;
        stepCost = ai.estimatedCostCents ?? 0;
        lastModelId = ai.modelId;
        lastProvider = ai.provider;
      } else {
        nodeStatus = "blocked";
        summary = "No executable handler for this capability. No action performed.";
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "capability_execution_error";
      const isMissingConfig = msg.startsWith("Missing ") || msg.includes("configuration_required");
      nodeStatus = isMissingConfig ? "blocked" : "failed";
      summary = isMissingConfig ? `CONFIGURATION REQUIRED: ${msg}` : `Execution failed: ${msg}`;
    }

    totalCostCents += stepCost;
    reports.push({
      stepOrder: step.stepOrder,
      capabilityId: step.capabilityId,
      status: nodeStatus,
      summary,
      actualCostCents: stepCost,
    });

    if (params.graphId) {
      const {data:saved,error:saveError}=await params.db
        .from("nexus_task_nodes")
        .update({
          status: nodeStatus === "succeeded" ? "completed" : nodeStatus,
          output_summary: summary,
          actual_cost_cents: stepCost,
        })
        .eq("graph_id", params.graphId)
        .eq("workspace_id",params.workspaceId)
        .eq("step_order", step.stepOrder).eq("status","running").select("id").maybeSingle();
      if(saveError||!saved)throw new Error("Task result requires reconciliation");
    }
    // Sequential dependencies cannot execute until the previous step is verified.
    if(nodeStatus!=="succeeded")break;
  }

  return { reports, totalCostCents, modelId: lastModelId, provider: lastProvider };
}

export async function runNexusOrchestration(params: {
  db: SupabaseClient;
  workspaceId: string;
  userId: string;
  mode: MuseInteractionMode;
  objective: string;
  businessContext: string;
}): Promise<NexusExecutionOutcome> {
  const dedupeKey = JSON.stringify([params.workspaceId, params.userId, params.mode, params.objective, params.businessContext]);
  const existing = IN_FLIGHT_FINGERPRINTS.get(dedupeKey);
  if (existing) {
    return existing;
  }

  const promise = (async (): Promise<NexusExecutionOutcome> => {
    const plan = buildNexusTaskPlan(params.objective);

    // PLAN mode returns structured plan without initiating external actions.
    if (params.mode === "PLAN") {
      const ai = await executeIntelligentTask({
        db: params.db,
        workspaceId: params.workspaceId,
        userId: params.userId,
        agentId: "trinity_ceo",
        taskCategory: "strategic_reasoning",
        routingMode: "balanced",
        instructions:
          "You are MUSE, the personal executive assistant of Trinity AI. Develop a concise, structured execution plan using the provided Company Context and Proposed Steps. Do not execute external actions. Never invent numbers not in context.",
        prompt: `Context:\n${params.businessContext}\n\nProposed Steps:\n${plan.steps.map((s) => `${s.stepOrder}. [${s.capabilityId}] ${s.description}`).join("\n")}\n\nObjective: ${params.objective}`,
        cacheNamespace: "muse_plan",
        cacheKey: JSON.stringify(["plan-v2",params.userId,params.objective,params.businessContext]),
      });

      return {
        graphId: null,
        mode: "PLAN",
        status: "planned",
        answer: ai.text,
        steps: plan.steps,
        estimatedCostCents: plan.totalEstimatedCostCents,
        requiresApproval: plan.requiresApproval,
        modelId: ai.modelId,
        provider: ai.provider,
        cacheHit: ai.cacheHit,
      };
    }

    // ASK mode answers directly from verified company data + cache.
    if (params.mode === "ASK") {
      const ai = await executeIntelligentTask({
        db: params.db,
        workspaceId: params.workspaceId,
        userId: params.userId,
        agentId: "trinity_ceo",
        taskCategory: "business_analysis",
        routingMode: "balanced",
        instructions:
          "You are MUSE, the owner's personal executive assistant. Answer concisely using ONLY the verified business context provided. Distinguish verified facts from recommendations. Never expose credentials or internal chain-of-thought.",
        prompt: `Verified Context:\n${params.businessContext}\n\nOwner Question: ${params.objective}`,
        cacheNamespace: "muse_ask",
        cacheKey: JSON.stringify(["ask-v2",params.userId,params.objective,params.businessContext]),
      });

      return {
        graphId: null,
        mode: "ASK",
        status: "completed",
        answer: ai.text,
        steps: plan.steps.slice(0, 1),
        estimatedCostCents: ai.estimatedCostCents ?? 0,
        requiresApproval: false,
        modelId: ai.modelId,
        provider: ai.provider,
        cacheHit: ai.cacheHit,
      };
    }

    // EXECUTE mode persists a durable task graph, reserves budget, and gates approvals.
    const initialStatus = plan.requiresApproval ? "awaiting_approval" : "running";
    const { data: graph, error: graphError } = await params.db
      .from("nexus_task_graphs")
      .insert({
        workspace_id: params.workspaceId,
        objective: params.objective,
        mode: "EXECUTE",
        status: initialStatus,
        estimated_cost_cents: plan.totalEstimatedCostCents,
        requires_approval: plan.requiresApproval,
        plan_summary: { steps: plan.steps },
      })
      .select("id")
      .single();

    if (graphError || !graph) throw new Error("Unable to persist NEXUS task graph");
    const graphId = String(graph.id);

    if (graphId) {
      const { error: nodesError } = await params.db.from("nexus_task_nodes").insert(
        plan.steps.map((s) => ({
          graph_id: graphId,
          workspace_id: params.workspaceId,
          step_order: s.stepOrder,
          capability_id: s.capabilityId,
          assigned_agent: s.assignedAgent,
          tier: s.tier,
          status: s.requiresApproval ? "awaiting_approval" : "queued",
          input_summary: s.description,
          estimated_cost_cents: s.estimatedCostCents,
        })),
      );
      if (nodesError) {
        await params.db.from("nexus_task_graphs").update({status:"failed",result_summary:"Unable to persist task steps"}).eq("id",graphId);
        throw new Error("Unable to persist NEXUS task steps");
      }
    }

    const reservation = await reserveWorkspaceBudget(
      params.db,
      params.workspaceId,
      graphId,
      plan.totalEstimatedCostCents,
    );

    if (!reservation.reserved) {
      if (graphId) {
        await params.db
          .from("nexus_task_graphs")
          .update({ status: "cancelled", result_summary: `Blocked: ${reservation.reason ?? "budget_limit"}` })
          .eq("id", graphId);
      }
      throw new Error(`Budget gate blocked execution (${reservation.reason ?? "limit_reached"}).`);
    }

    if (plan.requiresApproval) {
      return {
        graphId,
        mode: "EXECUTE",
        status: "awaiting_approval",
        answer: `Execution plan created (${plan.steps.length} steps, est. $${(plan.totalEstimatedCostCents / 100).toFixed(2)}). One or more actions require your explicit approval before external execution.`,
        steps: plan.steps,
        estimatedCostCents: plan.totalEstimatedCostCents,
        requiresApproval: true,
        modelId: "deterministic_engine",
        provider: "nexus",
        cacheHit: false,
      };
    }

    try {
      const exec = await executeNexusCapabilityNodes({
        db: params.db,
        workspaceId: params.workspaceId,
        userId: params.userId,
        graphId,
        objective: params.objective,
        businessContext: params.businessContext,
        steps: plan.steps,
      });

      const hasBlocked = exec.reports.some((r) => r.status === "blocked");
      const hasFailed = exec.reports.some((r) => r.status === "failed");
      const finalStatus = hasFailed || hasBlocked ? "failed" : exec.reports.some(r=>r.status==="waiting_provider") ? "waiting_provider" : "completed";
      const summaryText = exec.reports
        .map((r) => `Step ${r.stepOrder} [${r.capabilityId} · ${r.status}]: ${r.summary}`)
        .join("\n\n");

      if (graphId) {
        await params.db
          .from("nexus_task_graphs")
          .update({
            status: finalStatus,
            actual_cost_cents: exec.totalCostCents,
            result_summary: summaryText,
            updated_at: new Date().toISOString(),
          })
          .eq("id", graphId);
      }

      if (reservation.reservationId && finalStatus !== "waiting_provider") {
        await params.db
          .from("budget_reservations")
          .update({ status: "reconciled", actual_cents: exec.totalCostCents })
          .eq("id", reservation.reservationId);
      }

      return {
        graphId,
        mode: "EXECUTE",
        status: finalStatus,
        answer: summaryText,
        steps: plan.steps,
        estimatedCostCents: exec.totalCostCents,
        requiresApproval: false,
        modelId: exec.modelId,
        provider: exec.provider,
        cacheHit: false,
      };
    } catch (err) {
      // Preserve reservation on uncertain execution; releasing could permit double spending.
      if (graphId) {
        await params.db
          .from("nexus_task_graphs")
          .update({
            status: "failed",
            result_summary: err instanceof Error ? err.message : "execution_failed",
            updated_at: new Date().toISOString(),
          })
          .eq("id", graphId);
      }
      throw err;
    }
  })();

  IN_FLIGHT_FINGERPRINTS.set(dedupeKey, promise);
  try {
    return await promise;
  } finally {
    IN_FLIGHT_FINGERPRINTS.delete(dedupeKey);
  }
}
