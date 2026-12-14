import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  buildNexusTaskPlan,
  getCapability,
  UNIVERSAL_CAPABILITY_REGISTRY,
  type PlannedTaskStep,
} from "@/domain/capability-registry";
import { executeIntelligentTask } from "./trinity-intelligence.server";

const modelPlanSchema = z.object({
  summary: z.string().trim().min(1).max(1600),
  steps: z
    .array(
      z.object({
        capabilityId: z.string().trim().min(1).max(80),
        assignedAgent: z.string().trim().max(80).optional(),
        description: z.string().trim().min(1).max(400),
      }),
    )
    .min(1)
    .max(12),
});

interface NexusPlanningInput {
  db: SupabaseClient;
  workspaceId: string;
  userId: string;
  objective: string;
}

export interface NexusPlanningResult {
  plan: ReturnType<typeof buildNexusTaskPlan>;
  summary: string;
  modelId: string;
  provider: string;
  cacheHit: boolean;
  fallbackUsed: boolean;
}

function defaultAgent(capabilityId: string): string {
  switch (capabilityId) {
    case "apify_research":
      return "research_agent";
    case "ltx_video":
      return "marketing_agent";
    case "fal_image":
      return "marketing_agent";
    case "framer_web":
      return "marketing_agent";
    case "ghl_crm":
      return "sales_agent";
    case "gmail_inbox":
      return "customer_success_agent";
    case "stripe_billing":
      return "finance_agent";
    case "n8n_workflows":
      return "operations_agent";
    default:
      return "trinity_ceo";
  }
}

function parseModelPlan(raw: string): z.infer<typeof modelPlanSchema> | null {
  const start = raw.indexOf("{");
  const end = raw.lastIndexOf("}");
  if (start < 0 || end <= start) return null;
  try {
    const parsed = modelPlanSchema.safeParse(JSON.parse(raw.slice(start, end + 1)));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function fallbackResult(objective: string, reason: string): NexusPlanningResult {
  return {
    plan: buildNexusTaskPlan(objective),
    summary: reason,
    modelId: "deterministic_fallback",
    provider: "nexus",
    cacheHit: false,
    fallbackUsed: true,
  };
}

/** Model proposes a plan; the server derives approval, tier and cost from the registry. */
export async function planNexusObjective(input: NexusPlanningInput): Promise<NexusPlanningResult> {
  const fallback = buildNexusTaskPlan(input.objective);
  const availableCapabilities = UNIVERSAL_CAPABILITY_REGISTRY.filter(
    (item) =>
      item.toolId !== "gmail_inbox" ||
      (process.env["TRINITY_PLATFORM_OWNER_USER_ID"] &&
        input.userId === process.env["TRINITY_PLATFORM_OWNER_USER_ID"]),
  ).map((item) => ({
    toolId: item.toolId,
    provider: item.provider,
    description: item.description,
    supportedOperations: item.supportedOperations,
    excludedResponsibilities: item.excludedResponsibilities,
    requiresApproval: item.requiresApproval,
    executionType: item.executionType,
    defaultTier: item.defaultTier,
  }));

  try {
    const result = await executeIntelligentTask({
      db: input.db,
      workspaceId: input.workspaceId,
      userId: input.userId,
      agentId: "nexus_planner",
      taskCategory: "strategic_reasoning",
      routingMode: "balanced",
      cacheNamespace: "nexus_planner",
      cacheKey: JSON.stringify(["nexus-planner-v1", input.userId, input.objective]),
      instructions: [
        "You are NEXUS, Trinity's universal business task planner.",
        "Select only capabilities from the supplied allowlist and only their supported operations.",
        "Do not invent integrations, data, results, credentials, or execution status.",
        "Plan the minimum useful sequence. Include deterministic_engine first when a verified data check is needed.",
        "Never request direct sending, unapproved publishing, payments, refunds, deletion or unrestricted account changes.",
        "The server derives cost, tier and approval policy from the registry. You cannot override those controls.",
        'Return only JSON: { "summary": string, "steps": [{ "capabilityId": string, "assignedAgent": string, "description": string }] }.',
        "Do not include markdown fences or explanations outside the JSON.",
      ].join("\n"),
      prompt: [
        "Allowlisted capabilities:",
        JSON.stringify(availableCapabilities),
        "Business objective:",
        input.objective.slice(0, 3000),
      ].join("\n\n"),
    });

    const modelPlan = parseModelPlan(result.text);
    if (!modelPlan) {
      return {
        plan: fallback,
        summary:
          "The model plan could not be validated. NEXUS used its safe deterministic fallback; no external action was executed.",
        modelId: result.modelId,
        provider: result.provider,
        cacheHit: result.cacheHit,
        fallbackUsed: true,
      };
    }

    const steps: PlannedTaskStep[] = [];
    const seen = new Set<string>();
    const deterministic = getCapability("deterministic_engine");
    if (deterministic) {
      steps.push({
        stepOrder: 1,
        capabilityId: deterministic.toolId,
        assignedAgent: "trinity_ceo",
        tier: deterministic.defaultTier,
        requiresApproval: deterministic.requiresApproval,
        estimatedCostCents: deterministic.defaultEstimatedCostCents,
        description:
          "Read verified Company Brain, goals, permissions and recorded business state before external work.",
      });
      seen.add(deterministic.toolId);
    }

    for (const candidate of modelPlan.steps) {
      const capability = getCapability(candidate.capabilityId);
      if (!capability || seen.has(capability.toolId)) continue;
      if (
        capability.toolId === "gmail_inbox" &&
        (!process.env["TRINITY_PLATFORM_OWNER_USER_ID"] ||
          input.userId !== process.env["TRINITY_PLATFORM_OWNER_USER_ID"])
      )
        continue;
      const candidateAgent = candidate.assignedAgent?.trim() ?? "";
      const assignedAgent = /^[a-z][a-z0-9_]{1,60}$/.test(candidateAgent)
        ? candidateAgent
        : defaultAgent(capability.toolId);
      steps.push({
        stepOrder: steps.length + 1,
        capabilityId: capability.toolId,
        assignedAgent,
        tier: capability.defaultTier,
        requiresApproval: capability.requiresApproval,
        estimatedCostCents: capability.defaultEstimatedCostCents,
        description: candidate.description,
      });
      seen.add(capability.toolId);
    }

    if (steps.length === 1) {
      const inference = getCapability("neokens_inference");
      if (inference) {
        steps.push({
          stepOrder: 2,
          capabilityId: inference.toolId,
          assignedAgent: "trinity_ceo",
          tier: inference.defaultTier,
          requiresApproval: inference.requiresApproval,
          estimatedCostCents: inference.defaultEstimatedCostCents,
          description: "Synthesize a recommendation grounded in retrieved business evidence.",
        });
      }
    }

    if (steps.length === 0)
      return fallbackResult(
        input.objective,
        "No valid capability plan was returned; safe fallback used.",
      );
    const totalEstimatedCostCents = steps.reduce((sum, step) => sum + step.estimatedCostCents, 0);
    return {
      plan: {
        steps,
        totalEstimatedCostCents,
        requiresApproval: steps.some((step) => step.requiresApproval),
      },
      summary: modelPlan.summary,
      modelId: result.modelId,
      provider: result.provider,
      cacheHit: result.cacheHit,
      fallbackUsed: false,
    };
  } catch {
    return fallbackResult(
      input.objective,
      "The model planner is unavailable. NEXUS used its safe deterministic fallback; no external action was executed.",
    );
  }
}
