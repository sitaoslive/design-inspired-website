import { describe, it, expect, vi, beforeEach } from "vitest";
import { createClient } from "@supabase/supabase-js";
import type { PlannedTaskStep } from "@/domain/capability-registry";
import { executeNexusCapabilityNodes } from "@/services/nexus.server";
import { executeIntelligentTask } from "@/services/trinity-intelligence.server";
import { runLtxStudioRender } from "@/services/external-adapters.server";
import { reconcileWorkspaceStripeCheckouts } from "@/services/stripe.server";
import { dispatchN8nJob } from "@/services/n8n.server";

vi.mock("@/services/trinity-intelligence.server", () => ({ executeIntelligentTask: vi.fn() }));
vi.mock("@/services/stripe.server", () => ({
  reconcileWorkspaceStripeCheckouts: vi.fn(async () => ({
    checked: 0,
    inserted: 0,
    needsReview: 0,
  })),
}));
vi.mock("@/services/n8n.server", () => ({
  dispatchN8nJob: vi.fn(async () => ({ jobId: "job-test-1", dispatched: true })),
}));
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
  it("reconciles saved Stripe checkouts without falling back to inference", async () => {
    const result = await run([step("stripe_billing", 1)]);
    expect(reconcileWorkspaceStripeCheckouts).toHaveBeenCalledWith(db, "test-workspace");
    expect(result.reports[0]?.status).toBe("succeeded");
    expect(result.reports[0]?.summary).toContain("No new charge or refund was created");
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
  it("does not substitute inference for an unknown action", async () => {
    const result = await run([step("not_a_capability", 1), step("neokens_inference", 2)]);
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]?.status).toBe("blocked");
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
  it("does not mark a submitted render completed or execute later dependencies", async () => {
    const result = await run([step("ltx_video", 1), step("neokens_inference", 2)]);
    expect(runLtxStudioRender).toHaveBeenCalledTimes(1);
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]?.status).toBe("waiting_provider");
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
  it("prepares owner-reviewed outreach drafts but never sends them", async () => {
    const originalRpcDescriptor = Object.getOwnPropertyDescriptor(db, "rpc");
    const rpcMock = vi.fn(async () => ({ data: { created: 0 }, error: null }));
    Object.defineProperty(db, "rpc", { configurable: true, value: rpcMock });
    try {
      const result = await run([step("ghl_crm", 1)]);
      expect(result.reports[0]?.status).toBe("succeeded");
      expect(result.reports[0]?.summary).toContain("No outreach was sent");
      expect(rpcMock).toHaveBeenCalledWith("prepare_commercial_drafts", expect.any(Object));
    } finally {
      if (originalRpcDescriptor) {
        Object.defineProperty(db, "rpc", originalRpcDescriptor);
      } else {
        Reflect.deleteProperty(db, "rpc");
      }
    }
  });
  it("waits for the signed n8n callback before continuing dependent work", async () => {
    const result = await run([step("n8n_workflows", 1), step("neokens_inference", 2)]);
    expect(dispatchN8nJob).toHaveBeenCalledTimes(1);
    expect(result.reports).toHaveLength(1);
    expect(result.reports[0]?.status).toBe("waiting_provider");
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
});
