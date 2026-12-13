import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildNexusTaskPlan,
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
  const todayStart = `${new Date().toISOString().slice(0, 10)}T00:00:00Z`;
  const [{ data: cfg }, { data: activeRes }, { data: todayLogs }] = await Promise.all([
    db
      .from("neokens_gateway_config")
      .select("daily_limit_cents")
      .eq("workspace_id", workspaceId)
      .maybeSingle(),
    db
      .from("budget_reservations")
      .select("reserved_cents")
      .eq("workspace_id", workspaceId)
      .eq("status", "reserved"),
    db
      .from("ai_execution_logs")
      .select("actual_cost_usd_cents, estimated_cost_usd_cents")
      .eq("workspace_id", workspaceId)
      .gte("created_at", todayStart),
  ]);

  const dailyLimit = typeof cfg?.daily_limit_cents === "number" ? cfg.daily_limit_cents : 5000;
  if (dailyLimit === 0) {
    return { reserved: false, reason: "emergency_spending_stop_active" };
  }
  if (cents <= 0) return { reserved: true };

  let currentlyReserved = 0;
  for (const r of activeRes ?? []) {
    currentlyReserved += Number(r.reserved_cents ?? 0);
  }
  let spentToday = 0;
  for (const log of todayLogs ?? []) {
    spentToday += Number(log.actual_cost_usd_cents ?? log.estimated_cost_usd_cents ?? 0);
  }

  if (dailyLimit > 0 && spentToday + currentlyReserved + cents > dailyLimit) {
    return { reserved: false, reason: "daily_budget_limit_exceeded" };
  }

  const { data, error } = await db
    .from("budget_reservations")
    .insert({
      workspace_id: workspaceId,
      graph_id: graphId,
      reserved_cents: cents,
      status: "reserved",
    })
    .select("id")
    .single();

  if (error || !data) {
    return { reserved: false, reason: "budget_reservation_failed" };
  }

  return { reserved: true, reservationId: String(data.id) };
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
  status: "succeeded" | "blocked" | "failed";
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
    let nodeStatus: "succeeded" | "blocked" | "failed" = "succeeded";
    let summary = "";
    let stepCost = 0;

    try {
      if (step.capabilityId === "gmail_inbox") {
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
        summary = res.apifyRunTriggered
          ? `Executed Apify research (${res.source}): ${res.message}`
          : `Reused existing research (${res.source}): ${res.message}`;
      } else if (step.capabilityId === "ltx_video") {
        const res = await runLtxStudioRender({
          prompt: params.objective,
          aspect_ratio: "16:9",
        });
        summary = `Submitted LTX render job: ${JSON.stringify(res).slice(0, 180)}`;
        stepCost = step.estimatedCostCents;
      } else if (step.capabilityId === "fal_image") {
        const res = await runFalModel("fal-ai/flux/schnell", {
          prompt: params.objective,
        });
        summary = `Submitted fal.ai image job: ${JSON.stringify(res).slice(0, 180)}`;
        stepCost = step.estimatedCostCents;
      } else if (step.capabilityId === "framer_web") {
        await notifyFramerCms({
          objective: params.objective,
          workspace_id: params.workspaceId,
        });
        summary = "Dispatched structured CMS sync to Framer webhook.";
      } else if (step.capabilityId === "ghl_crm") {
        nodeStatus = "blocked";
        summary = "Prospect outreach queued for explicit per-message approval in Studio Console Queue.";
      } else if (step.capabilityId === "deterministic_engine") {
        summary = `Validated deterministic parameters for: ${step.description}`;
      } else {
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
      await params.db
        .from("nexus_task_nodes")
        .update({
          status: nodeStatus === "succeeded" ? "completed" : nodeStatus,
          output_summary: summary,
          actual_cost_cents: stepCost,
        })
        .eq("graph_id", params.graphId)
        .eq("step_order", step.stepOrder);
    }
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
  const dedupeKey = `${params.workspaceId}:${params.mode}:${params.objective.trim().toLowerCase()}`;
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
        cacheKey: `plan:${params.objective.trim().toLowerCase()}`,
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
        cacheKey: `ask:${params.objective.trim().toLowerCase()}`,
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
    const { data: graph } = await params.db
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

    const graphId = graph ? String(graph.id) : null;

    if (graphId) {
      await params.db.from("nexus_task_nodes").insert(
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
      const finalStatus = hasFailed ? "failed" : hasBlocked ? "blocked" : "completed";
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

      if (reservation.reservationId) {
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
      await releaseBudgetReservation(params.db, reservation.reservationId);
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
