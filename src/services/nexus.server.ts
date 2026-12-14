import { readMuseBusinessSnapshot } from "./muse-business.server";
import { readProviderRequestId } from "@/domain/provider-observation";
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
import { dispatchN8nJob, type N8nJobKind } from "./n8n.server";
import { reconcileWorkspaceStripeCheckouts } from "./stripe.server";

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
    p_workspace: workspaceId,
    p_graph: graphId,
    p_cents: cents,
  });
  if (error || !data || data.reserved !== true) {
    return {
      reserved: false,
      reason: error
        ? "budget_reservation_failed"
        : String(data?.reason ?? "budget_reservation_failed"),
    };
  }
  return {
    reserved: true,
    ...(typeof data.reservationId === "string" ? { reservationId: data.reservationId } : {}),
  };
}

export async function releaseBudgetReservation(
  db: SupabaseClient,
  reservationId?: string,
): Promise<void> {
  if (!reservationId) return;
  await db.from("budget_reservations").update({ status: "released" }).eq("id", reservationId);
}

export async function finishNexusGraph(
  db: SupabaseClient,
  workspaceId: string,
  graphId: string,
): Promise<{ status: string; summary: string }> {
  const { data, error } = await db.rpc("finish_nexus_graph", {
    p_workspace: workspaceId,
    p_graph: graphId,
  });
  if (error || !data || !["completed", "waiting_provider", "failed"].includes(String(data.status)))
    throw new Error("Execution needs reconciliation. Do not retry automatically.");
  return { status: String(data.status), summary: String(data.summary) };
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
      const { data: claimed, error } = await params.db
        .from("nexus_task_nodes")
        .update({ status: "running" })
        .eq("graph_id", params.graphId)
        .eq("workspace_id", params.workspaceId)
        .eq("step_order", step.stepOrder)
        .in("status", ["queued", "awaiting_approval"])
        .select("id")
        .maybeSingle();
      if (error || !claimed) throw new Error("Task step unavailable or already claimed");
    }
    let nodeStatus: "succeeded" | "blocked" | "failed" | "waiting_provider" = "succeeded";
    let summary = "";
    let stepCost = 0;
    let requestId: string | null = null;
    let providerModel: string | null = null;

    try {
      if (!getCapability(step.capabilityId)) {
        nodeStatus = "blocked";
        summary = "Unknown capability. No action executed.";
      } else if (step.capabilityId === "gmail_inbox") {
        if (
          !process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ||
          params.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"]
        )
          throw new Error("Mailbox access requires the designated platform owner");
        const res = await listGmailThreads("in:inbox", 5);
        summary =
          res.threads.length === 0
            ? "Gmail inbox checked: 0 matching threads."
            : `Retrieved ${res.threads.length} Gmail threads: ${res.threads.map((t) => `[${t.id}] ${t.snippet.slice(0, 80)}`).join(" | ")}`;
      } else if (step.capabilityId === "apify_research") {
        const res = await runIncrementalResearch({
          db: params.db,
          workspaceId: params.workspaceId,
          requestedBy: params.userId,
          segment: "general",
          query: params.objective,
          city: "Global",
          limit: 10,
        });
        nodeStatus = res.apifyRunTriggered && res.runId ? "waiting_provider" : "succeeded";
        requestId = res.runId ?? null;
        providerModel = res.runId ? "apify/google-search-scraper" : null;
        summary = res.message;
        stepCost = nodeStatus === "waiting_provider" ? step.estimatedCostCents : 0;
      } else if (step.capabilityId === "ltx_video") {
        const res = await runLtxStudioRender({
          prompt: params.objective,
          aspect_ratio: "16:9",
        });
        nodeStatus = "waiting_provider";
        requestId = readProviderRequestId(res);
        providerModel = "ltx_video";
        summary = requestId
          ? "Render submitted; use Check provider result."
          : "Submission returned no verifiable request ID; manual reconciliation required.";
        stepCost = step.estimatedCostCents;
      } else if (step.capabilityId === "fal_image") {
        const res = await runFalModel("fal-ai/flux/schnell", {
          prompt: params.objective,
        });
        nodeStatus = "waiting_provider";
        requestId = readProviderRequestId(res);
        providerModel = "fal-ai/flux/schnell";
        summary = requestId
          ? "Image submitted; use Check provider result."
          : "Submission returned no verifiable request ID; manual reconciliation required.";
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
        const { data: prepared, error: prepareError } = await params.db.rpc(
          "prepare_commercial_drafts",
          {
            p_workspace: params.workspaceId,
            p_actor: params.userId,
            p_limit: 3,
          },
        );
        if (prepareError || !prepared)
          throw new Error("Approved outreach drafts could not be prepared");
        const created = Number(prepared.created ?? 0);
        summary =
          created > 0
            ? `Prepared ${created} evidence-backed outreach draft(s) in the owner review queue. No message was sent; review and approve each draft in Queue.`
            : "No eligible prospect/demonstration pair is ready for a draft. No outreach was sent.";
        nodeStatus = "succeeded";
        stepCost = 0;
      } else if (step.capabilityId === "stripe_billing") {
        const result = await reconcileWorkspaceStripeCheckouts(params.db, params.workspaceId);
        summary = `Checked ${result.checked} saved checkout(s); ${result.inserted} payment(s) fulfilled; ${result.needsReview} require manual review. No new charge or refund was created.`;
        nodeStatus = "succeeded";
        stepCost = 0;
      } else if (step.capabilityId === "n8n_workflows") {
        const text = params.objective.toLowerCase();
        const kind: N8nJobKind = /research|market|competitor/.test(text)
          ? "research.run"
          : /draft|email|outreach|reply/.test(text)
            ? "message.draft"
            : /payment|billing|stripe|reconcil/.test(text)
              ? "payments.reconcile"
              : "prospect.score";
        const dispatch = await dispatchN8nJob({
          db: params.db,
          workspaceId: params.workspaceId,
          kind,
          idempotencyKey: `nexus:${params.graphId ?? "direct"}:${step.stepOrder}:${kind}`,
          input: { objective: params.objective.slice(0, 2000), source: "nexus_approved_execution" },
        });
        if (!dispatch.dispatched || !dispatch.jobId) {
          summary = `Background workflow was not dispatched: ${dispatch.reason ?? "provider_unavailable"}.`;
          nodeStatus = "blocked";
        } else {
          summary = `Dispatched allowlisted ${kind} job ${dispatch.jobId}. Waiting for its signed n8n completion callback; no downstream step has run.`;
          nodeStatus = "waiting_provider";
          requestId = dispatch.jobId;
          providerModel = kind;
        }
        stepCost = 0;
      } else if (step.capabilityId === "deterministic_engine") {
        const evidence = await readMuseBusinessSnapshot(
          params.db,
          params.workspaceId,
          params.userId,
        );
        summary = "Live recorded business snapshot: " + JSON.stringify(evidence);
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
      const { data: saved, error: saveError } = await params.db
        .from("nexus_task_nodes")
        .update({
          status: nodeStatus === "succeeded" ? "completed" : nodeStatus,
          output_summary: summary,
          actual_cost_cents: stepCost,
          provider_request_id: requestId,
          provider_model_id: providerModel,
        })
        .eq("graph_id", params.graphId)
        .eq("workspace_id", params.workspaceId)
        .eq("step_order", step.stepOrder)
        .eq("status", "running")
        .select("id")
        .maybeSingle();
      if (saveError || !saved) throw new Error("Task result requires reconciliation");
    }
    // Sequential dependencies cannot execute until the previous step is verified.
    if (nodeStatus !== "succeeded") break;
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
  const dedupeKey = JSON.stringify([
    params.workspaceId,
    params.userId,
    params.mode,
    params.objective,
    params.businessContext,
  ]);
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
        cacheKey: JSON.stringify([
          "plan-v2",
          params.userId,
          params.objective,
          params.businessContext,
        ]),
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
        cacheKey: JSON.stringify([
          "ask-v2",
          params.userId,
          params.objective,
          params.businessContext,
        ]),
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

    // A graph is visible only after all steps and its budget are committed.
    const { data: prepared, error: prepareError } = await params.db.rpc("prepare_nexus_execution", {
      p_workspace: params.workspaceId,
      p_actor: params.userId,
      p_objective: params.objective,
      p_steps: plan.steps,
      p_context: params.businessContext,
    });
    if (
      prepareError ||
      !prepared ||
      typeof prepared.graphId !== "string" ||
      !["running", "awaiting_approval"].includes(String(prepared.status))
    )
      throw new Error(
        "Execution could not be prepared. Check available budget and migration 0022.",
      );
    const graphId = prepared.graphId;
    if (prepared.status === "awaiting_approval") {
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

    const exec = await executeNexusCapabilityNodes({
      db: params.db,
      workspaceId: params.workspaceId,
      userId: params.userId,
      graphId,
      objective: params.objective,
      businessContext: params.businessContext,
      steps: plan.steps,
    });

    const { status: finalStatus, summary: summaryText } = await finishNexusGraph(
      params.db,
      params.workspaceId,
      graphId,
    );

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
  })();

  IN_FLIGHT_FINGERPRINTS.set(dedupeKey, promise);
  try {
    return await promise;
  } finally {
    IN_FLIGHT_FINGERPRINTS.delete(dedupeKey);
  }
}
