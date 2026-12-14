import { describe, expect, it } from "vitest";
import {
  deriveBusinessActionPolicy,
  getActionTypeForCapability,
  getAgentForDepartment,
  getConnectorForAction,
  getConnectorForCapability,
  getDefaultCapabilityForAction,
} from "@/domain/customer-business";

describe("customer Business OS action policy", () => {
  it("allows internal planning tasks without external approval", () => {
    const policy = deriveBusinessActionPolicy("internal_task", false);
    expect(policy.requiresApproval).toBe(false);
    expect(policy.taskStatus).toBe("open");
    expect(policy.approvalStatus).toBe("not_required");
    expect(policy.connectorKey).toBeNull();
  });

  it("blocks external actions until the required customer connection exists", () => {
    const policy = deriveBusinessActionPolicy("external_message", false);
    expect(policy.requiresApproval).toBe(true);
    expect(policy.taskStatus).toBe("blocked");
    expect(policy.approvalStatus).toBe("needs_connection");
    expect(policy.connectorKey).toBe("google_workspace");
    expect(policy.blockedReason).toContain("Connect google_workspace");
  });

  it("still requires owner approval when an integration is connected", () => {
    const policy = deriveBusinessActionPolicy("financial_transaction", true);
    expect(policy.requiresApproval).toBe(true);
    expect(policy.taskStatus).toBe("awaiting_approval");
    expect(policy.approvalStatus).toBe("pending");
    expect(policy.connectorKey).toBe("stripe");
  });

  it("maps business work to internal capabilities and verified connectors", () => {
    expect(getAgentForDepartment("sales")).toBe("sales_agent");
    expect(getAgentForDepartment("marketing")).toBe("marketing_agent");
    expect(getAgentForDepartment("finance")).toBe("finance_agent");
    expect(getDefaultCapabilityForAction("research")).toBe("apify_research");
    expect(getConnectorForAction("crm_update")).toBe("gohighlevel");
    expect(getConnectorForCapability("ltx_video")).toBe("ltx_studio");
    expect(getActionTypeForCapability("fal_image", "internal_task")).toBe("creative_generation");
    expect(getConnectorForAction("integration_setup")).toBeNull();
  });
});
