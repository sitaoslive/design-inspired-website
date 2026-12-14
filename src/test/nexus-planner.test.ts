import { createClient } from "@supabase/supabase-js";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  executeIntelligentTask,
  type IntelligenceRunResult,
} from "@/services/trinity-intelligence.server";
import { planNexusObjective } from "@/services/nexus-planner.server";

vi.mock("@/services/trinity-intelligence.server", () => ({
  executeIntelligentTask: vi.fn(),
}));

const db = createClient("https://example.supabase.co", "test-key");

function modelResult(text: string): IntelligenceRunResult {
  return {
    requestId: "request-1",
    text,
    provider: "neokens",
    modelId: "openai/gpt-6.1-sol",
    taskCategory: "strategic_reasoning",
    routingMode: "balanced",
    inputTokens: 100,
    outputTokens: 80,
    cachedTokens: 0,
    estimatedCostCents: 2,
    cacheHit: false,
    latencyMs: 120,
  };
}

describe("NEXUS model planner", () => {
  beforeEach(() => vi.clearAllMocks());

  it("accepts only registered capabilities and derives approval and cost from policy", async () => {
    vi.mocked(executeIntelligentTask).mockResolvedValue(
      modelResult(
        JSON.stringify({
          summary: "Prepare creative assets and evidence-backed CRM drafts.",
          steps: [
            {
              capabilityId: "fal_image",
              assignedAgent: "creative_director",
              description: "Create the approved key visual.",
            },
            {
              capabilityId: "unknown_tool",
              assignedAgent: "root",
              description: "Unsupported tool.",
            },
            {
              capabilityId: "ghl_crm",
              assignedAgent: "sales_director",
              description: "Prepare reviewed CRM drafts.",
            },
          ],
        }),
      ),
    );

    const result = await planNexusObjective({
      db,
      workspaceId: "workspace-1",
      userId: "customer-1",
      objective: "Prepare a campaign and sales follow-up plan",
    });

    expect(result.fallbackUsed).toBe(false);
    expect(result.plan.steps.map((step) => step.capabilityId)).toEqual([
      "deterministic_engine",
      "fal_image",
      "ghl_crm",
    ]);
    expect(result.plan.steps[1]?.requiresApproval).toBe(true);
    expect(result.plan.totalEstimatedCostCents).toBe(35);
  });

  it("falls back safely when the model does not return a valid allowlisted plan", async () => {
    vi.mocked(executeIntelligentTask).mockResolvedValue(
      modelResult("I would research, then email everyone."),
    );
    const result = await planNexusObjective({
      db,
      workspaceId: "workspace-1",
      userId: "customer-1",
      objective: "Analyse my business",
    });
    expect(result.fallbackUsed).toBe(true);
    expect(
      result.plan.steps.every(
        (step) =>
          step.capabilityId === "deterministic_engine" || step.capabilityId === "neokens_inference",
      ),
    ).toBe(true);
    expect(result.summary).toContain("fallback");
  });
});
