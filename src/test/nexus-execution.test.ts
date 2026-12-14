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

const rpcFetch = vi.fn<typeof fetch>();
const db = createClient("https://example.supabase.co", "test-key", {
  global: { fetch: rpcFetch },
});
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
  beforeEach(() => {
    vi.clearAllMocks();
    rpcFetch.mockReset();
    rpcFetch.mockResolvedValue(
      Response.json({ message: "Procedure unavailable" }, { status: 400 }),
    );
  });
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
  it("does not claim drafts or outreach succeeded when the guarded procedure fails", async () => {
    const result = await run([step("ghl_crm", 1)]);
    expect(result.reports[0]?.status).toBe("blocked");
    expect(result.reports[0]?.summary).toContain("commercial draft queue unavailable");
    expect(result.reports[0]?.summary).not.toContain("Prepared ");
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
  it("creates only reviewable drafts using the guarded workspace-scoped procedure", async () => {
    rpcFetch.mockResolvedValueOnce(Response.json({ created: 2, remainingQueueCapacity: 3 }));
    const result = await run([step("ghl_crm", 1)]);
    expect(result.reports[0]?.status).toBe("succeeded");
    expect(result.reports[0]?.summary).toContain(
      "Prepared 2 reviewable sales drafts. No outreach sent.",
    );
    expect(rpcFetch).toHaveBeenCalledTimes(1);
    const [url, init] = rpcFetch.mock.calls[0] ?? [];
    const request = url instanceof Request ? url.url : url instanceof URL ? url.href : url;
    expect(request).toContain("/rest/v1/rpc/prepare_commercial_drafts");
    if (typeof init?.body !== "string") throw new Error("Expected JSON body");
    expect(JSON.parse(init.body)).toEqual({
      p_workspace: "test-workspace",
      p_actor: "test-user",
      p_limit: 5,
    });
    expect(executeIntelligentTask).not.toHaveBeenCalled();
  });
});
