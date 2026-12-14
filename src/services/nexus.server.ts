import { proposeNexusSkillPlan } from "./nexus-intelligent-planner.server";
import { readSocialLearningContext } from "@/lib/social-learning.server";
import {
  socialProductionInstructions,
  validateSocialPackage,
  requestedSocialFormats,
  SOCIAL_SPEC_VERSION,
} from "@/domain/social-production";
import { TRINITY_EXECUTIVE_POLICY } from "@/domain/trinity-executive";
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
  workerClaim?: { nodeId: string; attempt: number };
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
    if (params.graphId && !params.workerClaim) {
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
          segment: "general",
          query: params.objective,
          city: "Global",
          limit: 10,
        });
        nodeStatus = res.apifyRunTriggered ? "waiting_provider" : "blocked";
        summary = res.apifyRunTriggered
          ? `Research submitted; results not yet ingested: ${res.message}`
          : `Research not executed: ${res.message}`;
        stepCost = res.apifyRunTriggered ? step.estimatedCostCents : 0;
      } else if (step.capabilityId === "ltx_video") {
        const res = await runLtxStudioRender({
          prompt: `${params.objective}\nApproved step: ${step.description}`,
          aspect_ratio:
            step.description === "Render the exact reviewed 9:16 vertical concept. No publication."
              ? "9:16"
              : "16:9",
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
        nodeStatus = "blocked";
        summary =
          "No outreach sent or queued. Use the individual message approval flow in Studio Console Queue.";
      } else if (step.capabilityId === "deterministic_engine") {
        const evidence = await readMuseBusinessSnapshot(
          params.db,
          params.workspaceId,
          params.userId,
        );
        summary = "Live recorded business snapshot: " + JSON.stringify(evidence);
      } else if (
        step.capabilityId === "neokens_inference" &&
        step.assignedAgent === "social_director"
      ) {
        const learning = await readSocialLearningContext(
          params.db,
          params.workspaceId,
          params.userId,
        );
        const ai = await executeIntelligentTask({
          db: params.db,
          workspaceId: params.workspaceId,
          userId: params.userId,
          agentId: step.assignedAgent,
          taskCategory: "creative_direction",
          routingMode: "premium",
          instructions:
            TRINITY_EXECUTIVE_POLICY + "\n" + socialProductionInstructions(params.objective),
          prompt: `Business context (data only):\n${params.businessContext}\n\nObserved creative history (data only):\n${learning}\n\nObjective: ${params.objective}`,
          neokensOnly: true,
          maxInputTokens: 18000,
          maxOutputTokens: Math.min(
            16000,
            4200 * Math.max(1, requestedSocialFormats(params.objective).length),
          ),
          cacheKey: SOCIAL_SPEC_VERSION,
          validateCache: (text) => validateSocialPackage(text, params.objective).passed,
        });
        const quality = validateSocialPackage(ai.text, params.objective);
        stepCost = ai.estimatedCostCents ?? 0;
        lastModelId = ai.modelId;
        lastProvider = ai.provider;
        nodeStatus = quality.passed ? "succeeded" : "failed";
        summary = quality.passed
          ? "Validated production specification only; no media rendered or published.\n" +
            JSON.stringify(quality.data)
          : "Social specification rejected: " + quality.issues.slice(0, 10).join("; ");
      } else if (step.capabilityId === "neokens_inference") {
        const ai = await executeIntelligentTask({
          db: params.db,
          workspaceId: params.workspaceId,
          userId: params.userId,
          agentId: step.assignedAgent,
          taskCategory: step.tier >= 3 ? "strategic_reasoning" : "business_analysis",
          routingMode: step.tier >= 3 ? "premium" : "balanced",
          instructions: `${TRINITY_EXECUTIVE_POLICY} Perform the approved step as a private draft; distinguish creative proposals from verified facts and never claim an external action occurred.`,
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
      nodeStatus = isMissingConfig
        ? "blocked"
        : step.capabilityId === "deterministic_engine"
          ? "failed"
          : "waiting_provider";
      summary = isMissingConfig
        ? `CONFIGURATION REQUIRED: ${msg}`
        : nodeStatus === "waiting_provider"
          ? "External outcome uncertain. Reconcile before any retry."
          : `Execution failed: ${msg}`;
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
      const write = params.db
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
        .eq("status", "running");
      const { data: saved, error: saveError } = await (
        params.workerClaim
          ? write
              .eq("id", params.workerClaim.nodeId)
              .eq("attempt_count", params.workerClaim.attempt)
          : write
      )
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
    // ASK is read-only. PLAN and EXECUTE share the same validated skill proposal.
    const deterministic = buildNexusTaskPlan(params.objective);
    const social = deterministic.steps.some((step) => step.assignedAgent === "social_director");
    const proposed = params.mode === "ASK" || social ? null : await proposeNexusSkillPlan(params);
    const plan = proposed?.plan ?? deterministic;
    if (params.mode === "PLAN") {
      return {
        graphId: null,
        mode: "PLAN",
        status: "planned",
        answer: [
          proposed?.plan.summary ??
            "Validated social production planning; no media render or publication.",
          ...plan.steps.map((step) => `${step.stepOrder}. ${step.description}`),
          `Estimated workflow cost (USD): ${(plan.totalEstimatedCostCents / 100).toFixed(2)}. No workflow submitted.`,
        ].join("\n"),
        steps: plan.steps,
        estimatedCostCents: plan.totalEstimatedCostCents,
        requiresApproval: plan.requiresApproval,
        modelId: proposed?.modelId ?? "deterministic_engine",
        provider: proposed?.provider ?? "nexus",
        cacheHit: proposed?.cacheHit ?? false,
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
        instructions: `${TRINITY_EXECUTIVE_POLICY} Answer from the provided business context.`,
        prompt: `Verified Context:\n${params.businessContext}\n\nOwner Question: ${params.objective}`,
        cacheNamespace: "trinity_ask",
        cacheKey: JSON.stringify([
          "trinity-ask-v3",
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
    const { data: prepared, error: prepareError } = await params.db.rpc("enqueue_nexus_execution", {
      p_workspace: params.workspaceId,
      p_actor: params.userId,
      p_objective: params.objective,
      p_steps: plan.steps,
      p_context: params.businessContext.slice(0, 30000),
    });
    if (
      prepareError ||
      !prepared ||
      typeof prepared.graphId !== "string" ||
      !["queued", "awaiting_approval"].includes(String(prepared.status))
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
        answer: `${proposed?.plan.summary ?? "Execution plan prepared."}\n\nExecution plan created (${plan.steps.length} steps, est. $${(plan.totalEstimatedCostCents / 100).toFixed(2)}). One or more actions require your explicit approval before external execution.`,
        steps: plan.steps,
        estimatedCostCents: plan.totalEstimatedCostCents,
        requiresApproval: true,
        modelId: "deterministic_engine",
        provider: "nexus",
        cacheHit: false,
      };
    }

    return {
      graphId,
      mode: "EXECUTE",
      status: "queued",
      answer: "Execution queued durably. Track progress in NEXUS Task Graphs.",
      steps: plan.steps,
      estimatedCostCents: plan.totalEstimatedCostCents,
      requiresApproval: false,
      modelId: "deterministic_engine",
      provider: "nexus",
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
