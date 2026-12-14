import { describe, it, expect, vi, beforeEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { PlannedTaskStep } from "@/domain/capability-registry";
import { executeNexusCapabilityNodes } from "@/services/nexus.server";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { runLtxStudioRender } from "@/services/external-adapters.server";

vi.mock("@/services/trinity-intelligence.server", () => ({ executeIntelligentTask: vi.fn() }));
vi.mock("@/services/external-adapters.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/services/external-adapters.server")>()),
  runLtxStudioRender: vi.fn(async () => ({ id: "test-render" })),
}));

const db = createClient("https://example.supabase.co", "test-key");
const step = (capabilityId: string, stepOrder: number): PlannedTaskStep => ({
  capabilityId,
  stepOrder,
  assignedAgent: "trinity_ceo",
  tier: 2,
  requiresApproval: true,
  estimatedCostCents: 10,
  description: "Test operation",
});
const run = (steps: PlannedTaskStep[]) =>
  executeNexusCapabilityNodes({
    db,
    workspaceId: "test-workspace",
    userId: "test-user",
    graphId: null,
    objective: "Test workflow",
    businessContext: "Test fixture only",
    steps,
  });
describe("Nexus execution truthfulness", () => {
  beforeEach(() => vi.clearAllMocks());
  it("does not substitute inference for unsupported billing or unknown actions", async () => {
    for (const id of ["stripe_billing", "not_a_capability"]) {
      const result = await run([step(id, 1), step("neokens_inference", 2)]);
      expect(result.reports).toHaveLength(1);
      expect(result.reports[0]?.status).toBe("blocked");
    }
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
  it("does not mark a submitted render completed or execute later dependencies", async () => {
    const result = await run([step("ltx_video", 1), step("neokens_inference", 2)]);
    expect(runLtxStudioRender).toHaveBeenCalledTimes(1);
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]?.status).toBe("waiting_provider");
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
  it("never claims outreach was queued when no send operation ran", async () => {
    const result = await run([step("ghl_crm", 1)]);
    expect(result.reports[0]?.status).toBe("blocked");
    expect(result.reports[0]?.summary).toContain("No outreach sent or queued");
  });
});
