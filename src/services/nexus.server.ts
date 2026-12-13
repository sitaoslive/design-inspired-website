import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildNexusTaskPlan,
  type PlannedTaskStep,
} from "@/domain/capability-registry";
import { executeIntelligentTask } from "./trinity-intelligence.server";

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
  if (cents <= 0) return { reserved: true };

  const [{ data: cfg }, { data: activeRes }] = await Promise.all([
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
  ]);

  const dailyLimit = typeof cfg?.daily_limit_cents === "number" ? cfg.daily_limit_cents : 5000;
  let currentlyReserved = 0;
  for (const r of activeRes ?? []) {
    currentlyReserved += Number(r.reserved_cents ?? 0);
  }

  if (dailyLimit > 0 && currentlyReserved + cents > dailyLimit) {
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
    return { reserved: true };
  }

  return { reserved: true, reservationId: String(data.id) };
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
          .update({ status: "cancelled", result_summary: "Daily budget limit reached." })
          .eq("id", graphId);
      }
      throw new Error("Budget limit exceeded: execution paused safely.");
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

    const ai = await executeIntelligentTask({
      db: params.db,
      workspaceId: params.workspaceId,
      userId: params.userId,
      agentId: "trinity_ceo",
      taskCategory: "strategic_reasoning",
      routingMode: "balanced",
      instructions:
        "You are MUSE coordinating execution through NEXUS. Summarize the verified outcome concisely based on the provided business context.",
      prompt: `Context:\n${params.businessContext}\n\nObjective: ${params.objective}`,
    });

    if (graphId) {
      await params.db
        .from("nexus_task_graphs")
        .update({
          status: "completed",
          actual_cost_cents: ai.estimatedCostCents ?? 0,
          result_summary: ai.text,
          updated_at: new Date().toISOString(),
        })
        .eq("id", graphId);
    }

    if (reservation.reservationId) {
      await params.db
        .from("budget_reservations")
        .update({ status: "reconciled", actual_cents: ai.estimatedCostCents ?? 0 })
        .eq("id", reservation.reservationId);
    }

    return {
      graphId,
      mode: "EXECUTE",
      status: "completed",
      answer: ai.text,
      steps: plan.steps,
      estimatedCostCents: ai.estimatedCostCents ?? 0,
      requiresApproval: false,
      modelId: ai.modelId,
      provider: ai.provider,
      cacheHit: ai.cacheHit,
    };
  })();

  IN_FLIGHT_FINGERPRINTS.set(dedupeKey, promise);
  try {
    return await promise;
  } finally {
    IN_FLIGHT_FINGERPRINTS.delete(dedupeKey);
  }
}
